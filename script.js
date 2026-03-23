// ── FİREBASE YARDIMCI FONKSİYONLARI ────────────────────────────────────────
function fbRef(path) {
    return typeof db !== 'undefined' ? db.ref(path) : null;
}

function fbAvailable() {
    return typeof db !== 'undefined' && db && typeof db.ref === 'function';
}

// RTDB key güvenliği: / . # $ [ ] karakterleri yasak
function isValidUsernameKey(username) {
    // Hem UI hem de RTDB için güvenli bir alt küme
    return /^[a-zA-Z0-9_]{3,20}$/.test(username);
}

function accountPath(username) {
    // username doğrulanmadan asla path'e sokma
    return 'accounts/' + username;
}

// Basit SHA-256 hash (client-side). Bu "tam güvenlik" değildir ama plaintext'ten iyidir.
async function sha256Hex(str) {
    const enc = new TextEncoder();
    const buf = await crypto.subtle.digest('SHA-256', enc.encode(str));
    const bytes = Array.from(new Uint8Array(buf));
    return bytes.map(b => b.toString(16).padStart(2, '0')).join('');
}

function defaultStats() {
    return {
        totalGames: 0,
        totalApples: 0,
        totalMoney: 0,
        maxSnakeLen: 0,
        totalMonstersKilled: 0,
        totalPlayTime: 0,
        recentScores: []
    };
}

function ensureAccountShape(acc) {
    if (!acc || typeof acc !== 'object') acc = {};
    if (!Array.isArray(acc.unlockedItems)) acc.unlockedItems = ['skin_default'];
    if (!acc.unlockedItems.includes('skin_default')) acc.unlockedItems.push('skin_default');
    if (typeof acc.money !== 'number') acc.money = parseInt(acc.money) || 0;
    if (typeof acc.highScore !== 'number') acc.highScore = parseInt(acc.highScore) || 0;
    if (!acc.equippedSkin) acc.equippedSkin = 'skin_default';
    if (!Array.isArray(acc.disabledPowers)) acc.disabledPowers = [];
    if (!acc.stats || typeof acc.stats !== 'object') acc.stats = defaultStats();
    if (!Array.isArray(acc.stats.recentScores)) acc.stats.recentScores = [];
    return acc;
}

// Hesapları Firebase'den oku
function loadAccountsFromFirebase(callback) {
    const ref = fbRef('accounts');
    if (!ref) { callback({}); return; }
    ref.once('value').then(snap => {
        callback(snap.val() || {});
    }).catch(() => callback({}));
}

// Hesabı Firebase'e kaydet
function saveAccountToFirebase(username, data) {
    const ref = fbRef(accountPath(username));
    if (!ref) return;
    ref.set(data).catch(e => console.warn('FB write error:', e));
}

function deleteAccountFromFirebase(username) {
    const ref = fbRef(accountPath(username));
    if (!ref) return;
    ref.remove().catch(e => console.warn('FB delete error:', e));
}

// Hesabı Firebase'den tekil oku
function loadAccountFromFirebase(username, callback) {
    const ref = fbRef(accountPath(username));
    if (!ref) { callback(null); return; }
    ref.once('value').then(snap => callback(snap.val() || null)).catch(() => callback(null));
}

// Liderboard'u Firebase'den oku
function loadLeaderboardFromFirebase(callback) {
    const ref = fbRef('leaderboard');
    if (!ref) { callback([]); return; }
    ref.once('value').then(snap => {
        const val = snap.val();
        if (!val) { callback([]); return; }
        const arr = Object.values(val);
        arr.sort((a, b) => b.score - a.score);
        callback(arr.slice(0, 10));
    }).catch(() => callback([]));
}

// Liderboard'a kaydet (kullanıcı başına 1 en yüksek skor)
function saveLeaderboardToFirebase(name, score) {
    const ref = fbRef('leaderboard/' + name);
    if (!ref) return;
    ref.once('value').then(snap => {
        const existing = snap.val();
        if (!existing || score > existing.score) {
            ref.set({ name, score, date: new Date().toLocaleDateString('tr-TR') });
        }
    }).catch(e => console.warn('FB lb error:', e));
}

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const scoreElement = document.getElementById('score');
const highScoreElement = document.getElementById('highScore');
const moneyDisplay = document.getElementById('moneyDisplay');

const mainMenuScreen = document.getElementById('mainMenuScreen');
const storeScreen = document.getElementById('storeScreen');
const gameScreen = document.getElementById('gameScreen');
const storeSkinsContainer = document.getElementById('storeSkins');
const storePowersContainer = document.getElementById('storePowers');
const storeMoneyDisplay = document.getElementById('storeMoneyDisplay');

const menuPlayBtn = document.getElementById('menuPlayBtn');
const menuStoreBtn = document.getElementById('menuStoreBtn');
const storeBackBtn = document.getElementById('storeBackBtn');
const gameOverScreen = document.getElementById('gameOverScreen');
const finalScoreElement = document.getElementById('finalScore');
const earnedMoneyElement = document.getElementById('earnedMoney');
const restartBtn = document.getElementById('restartBtn');
const gameToMenuBtn = document.getElementById('gameToMenuBtn');

const lightModeBtn = document.getElementById('lightModeBtn');
const darkModeBtn = document.getElementById('darkModeBtn');
const resetAccountBtn = document.getElementById('resetAccountBtn');
const langToggleBtn = document.getElementById('langToggleBtn');

const accountBtn = document.getElementById('accountBtn');
const logoutBtn = document.getElementById('logoutBtn');
const accountModal = document.getElementById('accountModal');
const usernameInput = document.getElementById('usernameInput');
const passwordInput = document.getElementById('passwordInput');
const loginSubmitBtn = document.getElementById('loginSubmitBtn');
const closeAccountBtn = document.getElementById('closeAccountBtn');
const accountError = document.getElementById('accountError');
const currentUserDisplay = document.getElementById('currentUserDisplay');

const translations = {
    tr: {
        lightMode: "Aydinlik", darkMode: "Karanlik", reset: "Sifirla",
        title: "YILAN OYUNU", coinsLabel: "Para", scoreLabel: "Skor", bestLabel: "Rekor",
        playBtn: "Oyuna Basla", storeBtn: "Magaza",
        storeTitle: "Magaza", balance: "Bakiye:",
        storeSkinsTitle: "Gorunumler (Skinler)", storePowersTitle: "Ozel Gucler (Pasif)",
        returnMenu: "Ana Menuye Don",
        gameOver: "Oyun Bitti", earnedCoins: "Bu Tur Kazanilan Para:",
        finalScore: "Final Skor:", playAgain: "Tekrar Oyna", menuBtn: "Menuye Don",
        hint: "Hareket etmek icin Yukari Asagi Sag Sol veya W A S D kullanin.",
        paused: "DURAKLATILDI",
        confirmReset: "Tüm veri, paralar, yüksek skor, alınan güçler ve skinler SIFIRLANACAK! Emin misin?",
        notEnoughMoney: "Yeterli paraniz yok!",
        
        loginBtn: "Giriş", logoutBtn: "Çıkış", accountTitle: "Hesap Sistemi",
        usernamePh: "Kullanıcı Adı", passwordPh: "Şifre", wrongPassword: "Yanlış şifre!",
        loginSubmit: "Giriş / Kayıt", cancel: "İptal",
        accountHint: "Şifreniz yoksa hesabınız girdiğiniz şifreyle oluşturulur.",
        
        equipped: "Kusanildi",
        equip: "Kusan",
        activePassive: "Aktif (Pasif)",
        buy: "Satin Al",
        priceSuffix: "Para",

        power_x2_name: "Hasatçı (2x)", power_x2_desc: "Her elmada skor ve parayı x2 yapar.",
        power_wall_name: "Hayalet Modu", power_wall_desc: "Duvarlara çarpınca ölmezsin, karşıdan çıkarsın.",
        power_magnet_name: "Mıknatıs", power_magnet_desc: "Yakınındaki elmaları (2 birim) otomatik yutarsın.",
        power_shield_name: "Kalkan", power_shield_desc: "Kendine çarpınca ölmezsin, sadece kuyruk kopar.",
        power_x3_name: "Efsane Hasatçı (3x)", power_x3_desc: "Her elmada skor ve parayı x3 yapar! Çok güçlü.",
        power_slowmonster_name: "Yavaşlatıcı", power_slowmonster_desc: "Canavar her 2 adımda bir hareket eder. Nefes al!",
        power_bigmagnet_name: "Süper Mıknatıs", power_bigmagnet_desc: "4 birim menzilden elmaları çeker. Dev kapsama!",
        power_extralife_name: "Ekstra Can", power_extralife_desc: "Oyun bitince bir kez canlanırsın. Ölüm yok!",
        power_speedboost_name: "Hız Artışı", power_speedboost_desc: "Yılan biraz daha hızlı hareket eder. Reflekslerini test et!",
        power_doublefood_name: "Çift Yemek", power_doublefood_desc: "Her zaman 2 elma birden çıkar. İkili ödül!",
        skin_default_name: "Klasik Yeşil", skin_default_desc: "Standart yeşil yılan. Ücretsiz.",
        skin_gray_name: "Kül Kedisi", skin_gray_desc: "Sade gri, dikkati dağıtmaz.",
        skin_red_name: "Volkan", skin_red_desc: "Ateş gibi kızıl degrade geçiş.",
        skin_blue_name: "Okyanus", skin_blue_desc: "Derin mavi dalga geçişi.",
        skin_gold_name: "Kraliyet", skin_gold_desc: "Parlayan altın sarısı geçiş.",
        skin_rainbow_name: "Gökkuşağı (Efsane)", skin_rainbow_desc: "7 renkli sürekli değişen kusursuz geçiş!",
        skin_pink_name: "Sakura", skin_pink_desc: "Yumuşak pembe çiçek rengi geçişi.",
        skin_toxic_name: "Zehirli", skin_toxic_desc: "Neon yeşil zehir damlası geçişi.",
        skin_night_name: "Gece Yarısı", skin_night_desc: "Koyu lacivert - siyah karanlık geçiş.",
        skin_candy_name: "Şeker", skin_candy_desc: "Pembe-mor tatlı şeker geçişi.",
        skin_ice_name: "Buzul", skin_ice_desc: "Beyaz-açık mavi buz kristali geçişi.",
        skin_lava_name: "Lav", skin_lava_desc: "Kırmızı-turuncu-sarı lav akışı geçişi.",
        skin_forest_name: "Orman", skin_forest_desc: "Koyu yeşil-açık yeşil orman tonu geçişi.",
        skin_sunset_name: "Günbatımı", skin_sunset_desc: "Turuncu-pembe-mor gün batımı geçişi.",
        skin_galaxy_name: "Galaksi (Efsane)", skin_galaxy_desc: "Mor-lacivert-pembe galaksi geçişi. Uzayın derinliği!",
        skin_void_name: "Karanlık Boşluk (Efsane)", skin_void_desc: "Saf siyah, gece yarısı moru. Mutlak karanlık!",
        skin_aurora_name: "Aurora (Efsane)", skin_aurora_desc: "Kuzey ışıkları: yeşil-mavi-mor nefes kesen geçiş!"
    },
    en: {
        lightMode: "Light", darkMode: "Dark", reset: "Reset",
        title: "SNAKE GAME", coinsLabel: "Coins", scoreLabel: "Score", bestLabel: "Best",
        playBtn: "Play Game", storeBtn: "Store",
        storeTitle: "Store", balance: "Balance:",
        storeSkinsTitle: "Skins & Looks", storePowersTitle: "Special Powers",
        returnMenu: "Return to Menu",
        gameOver: "Game Over", earnedCoins: "Coins Earned This Run:",
        finalScore: "Final Score:", playAgain: "Play Again", menuBtn: "Main Menu",
        hint: "Use Arrow Keys or W A S D to move.",
        paused: "PAUSED",
        confirmReset: "All data, coins, high score, powers, and skins will be RESET! Are you sure?",
        notEnoughMoney: "Not enough coins!",
        
        loginBtn: "Login", logoutBtn: "Logout", accountTitle: "Account System",
        usernamePh: "Username", passwordPh: "Password", wrongPassword: "Wrong password!",
        loginSubmit: "Login / Register", cancel: "Cancel",
        accountHint: "If you don't have an account, it will be created with the password you enter.",
        
        equipped: "Equipped",
        equip: "Equip",
        activePassive: "Active (Passive)",
        buy: "Buy",
        priceSuffix: "Coins",

        power_x2_name: "Harvester (2x)", power_x2_desc: "Doubles score and coins per apple.",
        power_wall_name: "Ghost Mode", power_wall_desc: "Pass through walls, appear on the other side.",
        power_magnet_name: "Magnet", power_magnet_desc: "Auto-swallows apples within 2 units.",
        power_shield_name: "Shield", power_shield_desc: "Hitting yourself cuts tail instead of dying.",
        power_x3_name: "Legend Harvester (3x)", power_x3_desc: "Triples score and coins per apple! Very powerful.",
        power_slowmonster_name: "Slow Monster", power_slowmonster_desc: "Monster moves every 2 steps. Take a breath!",
        power_bigmagnet_name: "Super Magnet", power_bigmagnet_desc: "Pulls apples from 4 units away. Huge range!",
        power_extralife_name: "Extra Life", power_extralife_desc: "Revive once when game ends. No death!",
        power_speedboost_name: "Speed Boost", power_speedboost_desc: "Snake moves faster. Test your reflexes!",
        power_doublefood_name: "Double Food", power_doublefood_desc: "2 apples always spawn at once. Double reward!",
        skin_default_name: "Classic Green", skin_default_desc: "Standard green snake. Free.",
        skin_gray_name: "Cinderella", skin_gray_desc: "Simple gray, distraction-free.",
        skin_red_name: "Volcano", skin_red_desc: "Fiery red gradient transition.",
        skin_blue_name: "Ocean", skin_blue_desc: "Deep blue wave gradient.",
        skin_gold_name: "Royal", skin_gold_desc: "Glowing gold gradient.",
        skin_rainbow_name: "Rainbow (Legendary)", skin_rainbow_desc: "7-color constantly shifting flawless gradient!",
        skin_pink_name: "Sakura", skin_pink_desc: "Soft pink blossom gradient.",
        skin_toxic_name: "Toxic", skin_toxic_desc: "Neon green poison drop gradient.",
        skin_night_name: "Midnight", skin_night_desc: "Dark navy to black darkness gradient.",
        skin_candy_name: "Candy", skin_candy_desc: "Pink-purple sweet candy gradient.",
        skin_ice_name: "Glacier", skin_ice_desc: "White to light blue ice crystal gradient.",
        skin_lava_name: "Lava", skin_lava_desc: "Red-orange-yellow lava flow gradient.",
        skin_forest_name: "Forest", skin_forest_desc: "Dark to light green forest tone gradient.",
        skin_sunset_name: "Sunset", skin_sunset_desc: "Orange-pink-purple sunset gradient.",
        skin_galaxy_name: "Galaxy (Legendary)", skin_galaxy_desc: "Purple-navy-pink galaxy gradient. Depths of space!",
        skin_void_name: "Dark Void (Legendary)", skin_void_desc: "Pure black, midnight purple. Absolute darkness!",
        skin_aurora_name: "Aurora (Legendary)", skin_aurora_desc: "Northern lights: green-blue-purple breathtaking gradient!"
    }
};

let currentLang = localStorage.getItem('snakeLang') || 'tr';

function applyLanguage() {
    const t = translations[currentLang];
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (t[key]) el.textContent = t[key];
    });
    if (usernameInput) usernameInput.placeholder = t.usernamePh;
    if (passwordInput) passwordInput.placeholder = t.passwordPh;
    if (langToggleBtn) langToggleBtn.textContent = currentLang === 'tr' ? 'EN' : 'TR';
    if (storeScreen && !storeScreen.classList.contains('hidden')) renderStore();
}

if (langToggleBtn) {
    langToggleBtn.addEventListener('click', () => {
        currentLang = currentLang === 'tr' ? 'en' : 'tr';
        localStorage.setItem('snakeLang', currentLang);
        applyLanguage();
    });
}

if (resetAccountBtn) {
    resetAccountBtn.addEventListener('click', () => {
        const t = translations[currentLang];
        if (confirm(t.confirmReset)) {
            // Sadece bu oyuna ait anahtarları temizle
            Object.keys(localStorage).forEach(k => {
                if (k.startsWith('snake')) localStorage.removeItem(k);
            });
            location.reload();
        }
    });
}

const GAME_SPEED = 100;
const SPAWN_SCORE_THRESHOLD = 10;

let isDarkMode = false;
let lastRenderTime = 0;

const STORE_ITEMS = [
    // ── GÜÇLER ──────────────────────────────────────────────────────────
    { id: 'power_x2',          type: 'power', name: 'Hasatçı (2x)',          desc: 'Her elmada x2.',        price: 500,  rarity: 'common' },
    { id: 'power_wall',        type: 'power', name: 'Hayalet Modu',           desc: 'Duvardan geç.',         price: 800,  rarity: 'rare'   },
    { id: 'power_magnet',      type: 'power', name: 'Mıknatıs',              desc: '2 birim çekim.',         price: 1000, rarity: 'rare'   },
    { id: 'power_shield',      type: 'power', name: 'Kalkan',                 desc: 'Kuyruk kopar ölmez.',   price: 1200, rarity: 'rare'   },
    { id: 'power_x3',          type: 'power', name: 'Efsane Hasatçı (3x)',   desc: 'Her elmada x3!',        price: 2000, rarity: 'epic'   },
    { id: 'power_slowmonster', type: 'power', name: 'Yavaşlatıcı',           desc: 'Canavar yavaşlar.',     price: 1500, rarity: 'rare'   },
    { id: 'power_bigmagnet',   type: 'power', name: 'Süper Mıknatıs',        desc: '4 birim çekim.',        price: 2500, rarity: 'epic'   },
    { id: 'power_extralife',   type: 'power', name: 'Ekstra Can',             desc: 'Bir kez canlanırsın.', price: 3000, rarity: 'epic'   },
    { id: 'power_speedboost',  type: 'power', name: 'Hız Artışı',            desc: 'Yılan hızlanır.',       price: 1800, rarity: 'rare'   },
    { id: 'power_doublefood',  type: 'power', name: 'Çift Yemek',            desc: 'Her an 2 elma çıkar.', price: 2200, rarity: 'epic'   },

    // ── SKİNLER — Solid ──────────────────────────────────────────────────
    { id: 'skin_default', type: 'skin', style: 'solid',    rarity: 'common',    price: 0,    name: 'Klasik Yeşil',      desc: 'Standart yeşil yılan.',       colors: ['#22c55e'] },
    { id: 'skin_gray',    type: 'skin', style: 'solid',    rarity: 'common',    price: 200,  name: 'Kül Kedisi',         desc: 'Sade gri.',                   colors: ['#9ca3af'] },
    { id: 'skin_white',   type: 'skin', style: 'solid',    rarity: 'common',    price: 300,  name: 'Kar Beyazı',         desc: 'Tertemiz beyaz yılan.',       colors: ['#f1f5f9'] },
    { id: 'skin_black',   type: 'skin', style: 'solid',    rarity: 'common',    price: 400,  name: 'Obsidyen',           desc: 'Saf siyah yılan.',            colors: ['#1e293b'] },
    { id: 'skin_orange',  type: 'skin', style: 'solid',    rarity: 'common',    price: 350,  name: 'Turuncu Ejder',      desc: 'Canlı turuncu yılan.',        colors: ['#f97316'] },
    { id: 'skin_purple',  type: 'skin', style: 'solid',    rarity: 'common',    price: 350,  name: 'Mor Büyücü',         desc: 'Gizemli mor yılan.',          colors: ['#a855f7'] },

    // ── SKİNLER — Gradient ───────────────────────────────────────────────
    { id: 'skin_red',     type: 'skin', style: 'gradient', rarity: 'rare',      price: 600,  name: 'Volkan',             desc: 'Ateş kızılı degrade.',        colors: ['#fde047', '#f97316', '#dc2626'] },
    { id: 'skin_blue',    type: 'skin', style: 'gradient', rarity: 'rare',      price: 900,  name: 'Okyanus',            desc: 'Derin mavi dalga.',           colors: ['#93c5fd', '#3b82f6', '#1e3a8a'] },
    { id: 'skin_gold',    type: 'skin', style: 'gradient', rarity: 'epic',      price: 1500, name: 'Kraliyet',           desc: 'Parlayan altın geçişi.',      colors: ['#fef08a', '#eab308', '#a16207'] },
    { id: 'skin_pink',    type: 'skin', style: 'gradient', rarity: 'rare',      price: 700,  name: 'Sakura',             desc: 'Pembe çiçek geçişi.',         colors: ['#fce7f3', '#f472b6', '#db2777'] },
    { id: 'skin_toxic',   type: 'skin', style: 'gradient', rarity: 'rare',      price: 800,  name: 'Zehirli',            desc: 'Neon yeşil zehir.',           colors: ['#d9f99d', '#84cc16', '#365314'] },
    { id: 'skin_night',   type: 'skin', style: 'gradient', rarity: 'rare',      price: 1000, name: 'Gece Yarısı',        desc: 'Lacivert-siyah karanlık.',    colors: ['#1e3a5f', '#0f172a', '#000000'] },
    { id: 'skin_candy',   type: 'skin', style: 'gradient', rarity: 'epic',      price: 1100, name: 'Şeker',              desc: 'Pembe-mor tatlı geçiş.',      colors: ['#fbcfe8', '#e879f9', '#7c3aed'] },
    { id: 'skin_ice',     type: 'skin', style: 'gradient', rarity: 'epic',      price: 1200, name: 'Buzul',              desc: 'Buz kristali geçişi.',        colors: ['#f0f9ff', '#bae6fd', '#0284c7'] },
    { id: 'skin_lava',    type: 'skin', style: 'gradient', rarity: 'epic',      price: 1300, name: 'Lav',                desc: 'Lav akışı geçişi.',           colors: ['#dc2626', '#ea580c', '#fbbf24'] },
    { id: 'skin_forest',  type: 'skin', style: 'gradient', rarity: 'rare',      price: 1000, name: 'Orman',              desc: 'Koyu-açık yeşil geçişi.',     colors: ['#14532d', '#16a34a', '#86efac'] },
    { id: 'skin_sunset',  type: 'skin', style: 'gradient', rarity: 'epic',      price: 1400, name: 'Günbatımı',          desc: 'Turuncu-pembe-mor geçiş.',    colors: ['#f97316', '#ec4899', '#7c3aed'] },

    // ── SKİNLER — Efsane ─────────────────────────────────────────────────
    { id: 'skin_rainbow', type: 'skin', style: 'gradient', rarity: 'legendary', price: 4000, name: 'Gökkuşağı (Efsane)',       desc: '7 renkli sürekli değişen!',     colors: ['#ff0000', '#ff7f00', '#ffff00', '#00ff00', '#0000ff', '#4b0082', '#9400d3'] },
    { id: 'skin_galaxy',  type: 'skin', style: 'gradient', rarity: 'legendary', price: 5000, name: 'Galaksi (Efsane)',          desc: 'Uzayın derinliği.',             colors: ['#4c1d95', '#1e3a8a', '#831843', '#ec4899'] },
    { id: 'skin_void',    type: 'skin', style: 'gradient', rarity: 'legendary', price: 6000, name: 'Karanlık Boşluk (Efsane)', desc: 'Mutlak karanlık.',              colors: ['#000000', '#1e1b4b', '#0f0a1e'] },
    { id: 'skin_aurora',  type: 'skin', style: 'gradient', rarity: 'legendary', price: 7500, name: 'Aurora (Efsane)',           desc: 'Kuzey ışıkları!',               colors: ['#6ee7b7', '#3b82f6', '#8b5cf6', '#ec4899'] },
];
let accounts = JSON.parse(localStorage.getItem('snakeAccounts')) || {};
let currentUser = localStorage.getItem('snakeCurrentUser') || null;

let globalMoney = 0;
let unlockedItems = ['skin_default'];
let equippedSkin = 'skin_default';
let highScore = 0;

let currentRunMoney = 0;
let applePoints = 1;
let hasWallPass = false;
let hasMagnet = false;
let hasShield = false;
let magnetRange = 2;
let hasExtraLife = false;
let extraLifeUsed = false;
let hasSlowMonster = false;
let hasSpeedBoost = false;
let hasDoubleFood = false;

// ── İSTATİSTİK SİSTEMİ ──────────────────────────────────────────────────────
function loadStats() {
    if (currentUser && accounts[currentUser]) {
        const acc = ensureAccountShape(accounts[currentUser]);
        return acc.stats || defaultStats();
    }
    const key = currentUser ? 'snakeStats_' + currentUser : 'snakeStats_guest';
    const st = JSON.parse(localStorage.getItem(key)) || defaultStats();
    if (!Array.isArray(st.recentScores)) st.recentScores = [];
    return st;
}
function saveStats(stats) {
    // Firebase'e bağlı kullanıcı: stats'i hesap objesinde tutup kaydı store save'e bırak
    if (currentUser) {
        if (!accounts[currentUser]) accounts[currentUser] = {};
        accounts[currentUser] = ensureAccountShape(accounts[currentUser]);
        accounts[currentUser].stats = stats;
        saveStoreState();
        return;
    }
    const key = currentUser ? 'snakeStats_' + currentUser : 'snakeStats_guest';
    localStorage.setItem(key, JSON.stringify(stats));
}
let gameStartTime = 0;
let sessionApples = 0;
let sessionMonstersKilled = 0;

function loadUserState() {
    if (currentUser && accounts[currentUser]) {
        let acc = ensureAccountShape(accounts[currentUser]);
        accounts[currentUser] = acc;
        globalMoney = acc.money;
        unlockedItems = acc.unlockedItems;
        equippedSkin = acc.equippedSkin;
        highScore = acc.highScore;
    } else {
        globalMoney = parseInt(localStorage.getItem('snakeMoney')) || 0;
        unlockedItems = JSON.parse(localStorage.getItem('snakeUnlockedItems')) || ['skin_default'];
        equippedSkin = localStorage.getItem('snakeEquippedSkin') || 'skin_default';
        highScore = parseInt(localStorage.getItem('snakeHighScore')) || 0;
    }
    
    if (!unlockedItems.includes('skin_default')) unlockedItems.push('skin_default');
    
    moneyDisplay.textContent = globalMoney;
    if (storeMoneyDisplay) storeMoneyDisplay.textContent = globalMoney;
    if (highScoreElement) highScoreElement.textContent = highScore;
    
    if (currentUser) {
        accountBtn.classList.add('hidden');
        logoutBtn.classList.remove('hidden');
        currentUserDisplay.textContent = currentUser;
        currentUserDisplay.style.display = 'block';
    } else {
        accountBtn.classList.remove('hidden');
        logoutBtn.classList.add('hidden');
        currentUserDisplay.style.display = 'none';
    }
}

let _fbSaveTimer = null;
function scheduleFirebaseSave() {
    if (!currentUser || !accounts[currentUser]) return;
    if (!fbAvailable()) return;
    if (_fbSaveTimer) clearTimeout(_fbSaveTimer);
    _fbSaveTimer = setTimeout(() => {
        const acc = ensureAccountShape(accounts[currentUser]);
        saveAccountToFirebase(currentUser, acc);
    }, 250);
}

function saveStoreState() {
    if (currentUser) {
        if (!accounts[currentUser]) accounts[currentUser] = {};
        accounts[currentUser] = ensureAccountShape(accounts[currentUser]);
        accounts[currentUser].money = globalMoney;
        accounts[currentUser].unlockedItems = unlockedItems;
        accounts[currentUser].equippedSkin = equippedSkin;
        accounts[currentUser].highScore = highScore;
        // Offline yedek
        localStorage.setItem('snakeAccounts', JSON.stringify(accounts));
        // Firebase ana kayıt
        scheduleFirebaseSave();
    } else {
        localStorage.setItem('snakeMoney', globalMoney);
        localStorage.setItem('snakeUnlockedItems', JSON.stringify(unlockedItems));
        localStorage.setItem('snakeEquippedSkin', equippedSkin);
        localStorage.setItem('snakeHighScore', highScore);
    }
    moneyDisplay.textContent = globalMoney;
    if (storeMoneyDisplay) storeMoneyDisplay.textContent = globalMoney;
}

loadUserState();
if (currentUser && fbAvailable()) {
    loadAccountFromFirebase(currentUser, (remoteAcc) => {
        if (!remoteAcc) return;
        accounts[currentUser] = ensureAccountShape(remoteAcc);
        localStorage.setItem('snakeAccounts', JSON.stringify(accounts));
        loadUserState();
    });
}

function renderStore() {
    const scrollPos = storeScreen.scrollTop; // scroll pozisyonunu kaydet
    storeSkinsContainer.innerHTML = '';
    storePowersContainer.innerHTML = '';
    storeMoneyDisplay.textContent = globalMoney;
    
    const t = translations[currentLang];
    STORE_ITEMS.forEach(item => {
        const isUnlocked = unlockedItems.includes(item.id);
        const isEquipped = equippedSkin === item.id;
        
        const card = document.createElement('div');
        card.className = 'store-item';
        
        let visualHtml = '';
        if (item.type === 'skin') {
             let gradCss = '';
             let isRainbow = item.id === 'skin_rainbow';
             if (isRainbow) {
                 gradCss = `background: linear-gradient(90deg, red, orange, yellow, lime, blue, purple);`;
             } else if (item.style === 'gradient' && item.colors.length > 1) {
                 gradCss = `background: linear-gradient(90deg, ${item.colors[0]}, ${item.colors[item.colors.length-1]});`;
             } else {
                 gradCss = `background: ${item.colors[0]};`;
             }
             const previewId = 'prev_' + item.id;
             visualHtml = `
                <div style="width:100%;height:20px;border-radius:10px;${gradCss}margin-bottom:0.3rem;border:2px solid var(--border-color);cursor:pointer;"
                     title="${currentLang === 'tr' ? 'Önizleme için tıkla' : 'Click to preview'}"
                     onclick="previewSkin('${item.id}')"></div>
             `;
        } else {
             const iconMap = {
                power_x2: '2×', power_wall: '', power_magnet: '',
                power_shield: '', power_x3: '3×', power_slowmonster: '',
                power_bigmagnet: '', power_extralife: '️', power_speedboost: '',
                power_doublefood: ''
             };
             let icon = iconMap[item.id] || '';
             visualHtml = `<div class="power-icon">${icon}</div>`;
        }
        
        let itemName = t[item.id + '_name'] || item.name;
        let itemDesc = t[item.id + '_desc'] || item.desc;

        let btnHtml = '';
        if (isUnlocked) {
            if (item.type === 'skin') {
                if (isEquipped) {
                    btnHtml = `<button class="secondary-btn store-btn" disabled>${t.equipped}</button>`;
                } else {
                    btnHtml = `<button class="primary-btn store-btn" onclick="equipSkin('${item.id}')">${t.equip}</button>`;
                }
            } else {
                const isDisabled = getDisabledPowers().includes(item.id);
                const toggleLabel = isDisabled
                    ? (currentLang === 'tr' ? 'Etkinlestir' : 'Enable')
                    : (currentLang === 'tr' ? 'Devre Disi Bırak' : 'Disable');
                const toggleStyle = isDisabled
                    ? 'color:#22c55e;border-color:#22c55e;'
                    : 'color:#ef4444;border-color:#ef4444;';
                btnHtml = `
                    <div style="font-size:0.75rem;font-weight:bold;margin-bottom:0.3rem;color:${isDisabled ? '#ef4444' : 'var(--accent-color)'}">
                        ${isDisabled ? (currentLang === 'tr' ? 'Devre Disi' : 'Disabled') : (currentLang === 'tr' ? 'Aktif' : 'Active')}
                    </div>
                    <button class="secondary-btn store-btn" style="${toggleStyle}" onclick="togglePower('${item.id}')">${toggleLabel}</button>
                `;
            }
        } else {
            btnHtml = `
                <div class="store-item-price">${item.price} ${t.priceSuffix}</div>
                <button class="primary-btn store-btn" onclick="buyItem('${item.id}', ${item.price})">${t.buy}</button>
            `;
        }
        
        const rarityColors = { common: '#6b7280', rare: '#3b82f6', epic: '#a855f7', legendary: '#f59e0b' };
        const rarityLabels = {
            tr: { common: 'Yaygın', rare: 'Nadir', epic: 'Epik', legendary: 'Efsane' },
            en: { common: 'Common', rare: 'Rare',  epic: 'Epic',  legendary: 'Legendary' }
        };
        const rarity = item.rarity || 'common';
        const rc = rarityColors[rarity];
        const rl = (rarityLabels[currentLang] || rarityLabels.tr)[rarity];
        const rarityBadge = `<span style="font-size:0.7rem;font-weight:bold;color:${rc};border:1px solid ${rc};border-radius:4px;padding:1px 5px;margin-bottom:0.3rem;display:inline-block;">${rl}</span>`;
        if (rarity === 'legendary') card.style.boxShadow = `0 0 10px ${rc}88`;
        if (rarity === 'epic') card.style.borderColor = rc;

        card.innerHTML = `
            ${visualHtml}
            ${rarityBadge}
            <h4>${itemName}</h4>
            <p>${itemDesc}</p>
            ${btnHtml}
        `;
        
        if (item.type === 'skin') {
            storeSkinsContainer.appendChild(card);
        } else {
            storePowersContainer.appendChild(card);
        }
    });
    requestAnimationFrame(() => { storeScreen.scrollTop = scrollPos; });
}

window.buyItem = function(id, price) {
    if (globalMoney >= price) {
        globalMoney -= price;
        unlockedItems.push(id);
        playSound('buy');
        saveStoreState();
        renderStore();
    } else {
        alert(translations[currentLang].notEnoughMoney);
    }
}

window.equipSkin = function(id) {
    equippedSkin = id;
    saveStoreState();
    renderStore();
}

// Güç aktif/pasif durumu (satın alınmış ama devre dışı bırakılabilir)
function getDisabledPowers() {
    if (currentUser && accounts[currentUser]) {
        const acc = ensureAccountShape(accounts[currentUser]);
        return acc.disabledPowers || [];
    }
    const key = currentUser ? 'snakeDisabled_' + currentUser : 'snakeDisabled_guest';
    return JSON.parse(localStorage.getItem(key)) || [];
}
function saveDisabledPowers(arr) {
    if (currentUser) {
        if (!accounts[currentUser]) accounts[currentUser] = {};
        accounts[currentUser] = ensureAccountShape(accounts[currentUser]);
        accounts[currentUser].disabledPowers = arr;
        saveStoreState();
        return;
    }
    const key = currentUser ? 'snakeDisabled_' + currentUser : 'snakeDisabled_guest';
    localStorage.setItem(key, JSON.stringify(arr));
}
function isPowerActive(id) {
    return unlockedItems.includes(id) && !getDisabledPowers().includes(id);
}
window.togglePower = function(id) {
    const disabled = getDisabledPowers();
    const idx = disabled.indexOf(id);
    if (idx === -1) disabled.push(id);
    else disabled.splice(idx, 1);
    saveDisabledPowers(disabled);
    renderStore();
}

function applyPowers() {
    applePoints    = 1;
    hasWallPass    = isPowerActive('power_wall');
    hasMagnet      = isPowerActive('power_bigmagnet') || isPowerActive('power_magnet');
    magnetRange    = isPowerActive('power_bigmagnet') ? 4 : 2;
    hasShield      = isPowerActive('power_shield');
    hasExtraLife   = isPowerActive('power_extralife');
    extraLifeUsed  = false;
    hasSlowMonster = isPowerActive('power_slowmonster');
    hasSpeedBoost  = isPowerActive('power_speedboost');
    hasDoubleFood  = isPowerActive('power_doublefood');
}

function getSkinDef() {
    let def = STORE_ITEMS.find(s => s.id === equippedSkin);
    if (!def) return STORE_ITEMS.find(s => s.id === 'skin_default');
    return def;
}

const _colorCache = new Map();
function interpolateColor(color1, color2, factor) {
    if (factor <= 0) return color1;
    if (factor >= 1) return color2;
    const f4 = Math.round(factor * 20) / 20; // 0.05 hassasiyet - cache hits artırır
    const key = color1 + color2 + f4;
    if (_colorCache.has(key)) return _colorCache.get(key);
    let hex1 = color1.replace('#', '');
    let hex2 = color2.replace('#', '');
    let r1 = parseInt(hex1.substring(0, 2), 16), g1 = parseInt(hex1.substring(2, 4), 16), b1 = parseInt(hex1.substring(4, 6), 16);
    let r2 = parseInt(hex2.substring(0, 2), 16), g2 = parseInt(hex2.substring(2, 4), 16), b2 = parseInt(hex2.substring(4, 6), 16);
    const result = 'rgb(' + Math.round(r1 + f4 * (r2 - r1)) + ',' + Math.round(g1 + f4 * (g2 - g1)) + ',' + Math.round(b1 + f4 * (b2 - b1)) + ')';
    if (_colorCache.size > 500) _colorCache.clear(); // bellek sızıntısı önle
    _colorCache.set(key, result);
    return result;
}

lightModeBtn.addEventListener('click', () => {
    document.body.classList.remove('dark-theme');
    lightModeBtn.classList.add('active');
    darkModeBtn.classList.remove('active');
    isDarkMode = false;
    localStorage.setItem('snakeDarkMode', '0');
});

darkModeBtn.addEventListener('click', () => {
    document.body.classList.add('dark-theme');
    darkModeBtn.classList.add('active');
    lightModeBtn.classList.remove('active');
    isDarkMode = true;
    localStorage.setItem('snakeDarkMode', '1');
});

// Dark mode yükle
if (localStorage.getItem('snakeDarkMode') === '1') {
    document.body.classList.add('dark-theme');
    darkModeBtn.classList.add('active');
    lightModeBtn.classList.remove('active');
    isDarkMode = true;
}


const gridSize = 20;
const tileCount = canvas.width / gridSize;

let snake = [];
let foods = [];
let cheatActive = false;
let cheatTimeout = null;
let keyBuffer = [];
const CHEAT_CODE = ['w','w','a','s','d','a','s','s'];
let dx = 0;
let dy = 0;
let score = 0;
let animationFrameId;
let isGameOver = false;
let gameStarted = false;
let isPaused = false;

let monster = [];
let monsterActive = false;
let monsterKilled = false;
let nextMonsterThreshold = SPAWN_SCORE_THRESHOLD;
let changingDirection = false;

function initGame() {
    snake = [
        { x: 10, y: 10 },
        { x: 10, y: 11 },
        { x: 10, y: 12 }
    ];
    
    applyPowers();
    
    dx = 0;
    dy = -1; 
    
    score = 0;
    currentRunMoney = 0;
    scoreElement.textContent = score;
    isGameOver = false;
    
    monster = [];
    monsterActive = false;
    monsterKilled = false;
    nextMonsterThreshold = SPAWN_SCORE_THRESHOLD;
    changingDirection = false;
    
    foods = [];
    cheatActive = false;
    clearTimeout(cheatTimeout);
    keyBuffer = [];
    isPaused = false;
    
    spawnFood();
    gameStartTime = performance.now();
    sessionApples = 0;
    sessionMonstersKilled = 0;
    monsterTickCounter = 0;
}

function activateCheat() {
    if (cheatActive) return;
    cheatActive = true;
    spawnFood();
    
    clearTimeout(cheatTimeout);
    cheatTimeout = setTimeout(() => {
        cheatActive = false;
        if (foods.length > 0) {
            foods = [foods[0]];
        } else {
            spawnFood();
        }
    }, 30000); 
}

function spawnFood() {
    if (cheatActive) {
        // Cheat: sadece 20 rastgele yemek koy, tüm ızgarayı tarama
        foods = [];
        const snakeSet = new Set(snake.map(p => p.x + ',' + p.y));
        const monsterSet = new Set(monster.map(p => p.x + ',' + p.y));
        let tries = 0;
        while (foods.length < 20 && tries++ < 400) {
            const tx = Math.floor(Math.random() * tileCount);
            const ty = Math.floor(Math.random() * tileCount);
            const key = tx + ',' + ty;
            if (!snakeSet.has(key) && !monsterSet.has(key)) foods.push({ x: tx, y: ty });
        }
    } else {
        const targetCount = hasDoubleFood ? 2 : 1;

        // Güç kapanırsa fazla elmayı düşür
        if (foods.length > targetCount) foods = foods.slice(0, targetCount);

        let attempts = 0;
        while (foods.length < targetCount && attempts++ < 600) {
            const cand = {
                x: Math.floor(Math.random() * tileCount),
                y: Math.floor(Math.random() * tileCount)
            };
            const clashSnake = snake.some(p => p.x === cand.x && p.y === cand.y);
            const clashMonster = monster.some(p => p.x === cand.x && p.y === cand.y);
            const clashFood = foods.some(f => f.x === cand.x && f.y === cand.y);
            if (!clashSnake && !clashMonster && !clashFood) foods.push(cand);
        }
    }
}

function addScoreAndMoney(amount) {
    // Skor her zaman amount kadar artar (elma = 1, canavar öldürme = canavar uzunluğu)
    score += amount;

    // Para: x2 veya x3 gücüne göre katlanır
    let moneyAmount = amount;
    if (unlockedItems.includes('power_x3'))      moneyAmount = amount * 3;
    else if (unlockedItems.includes('power_x2')) moneyAmount = amount * 2;

    currentRunMoney += moneyAmount;
    globalMoney     += moneyAmount;
    sessionApples++;

    // Parçacık efekti
    spawnParticles(lastEatenX, lastEatenY);

    scoreElement.textContent = score;
    moneyDisplay.textContent = globalMoney;
}


// ── CANVAS BİLDİRİM SİSTEMİ ─────────────────────────────────────────────────
let notifications = [];

function showNotification(text, color) {
    color = color || '#ffffff';
    notifications.push({ text: text, color: color, life: 1.0, y: canvas.height / 2 - 30 });
}

function updateAndDrawNotifications() {
    notifications = notifications.filter(n => n.life > 0);
    notifications.forEach(n => {
        n.life -= 0.018;
        n.y    -= 0.8;
        ctx.globalAlpha = Math.max(0, n.life);
        ctx.font = 'bold 20px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // Gölge
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillText(n.text, canvas.width / 2 + 1, n.y + 1);
        // Yazı
        ctx.fillStyle = n.color;
        ctx.fillText(n.text, canvas.width / 2, n.y);
    });
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
}

function gameLoop(currentTime) {
    if (isGameOver) return;
    
    animationFrameId = window.requestAnimationFrame(gameLoop);
    
    if (isPaused) {
        lastRenderTime = currentTime;
        // Duraklat yazısını canvas üzerine çiz
        const t = translations[currentLang];
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 32px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.paused, canvas.width / 2, canvas.height / 2);
        ctx.font = '14px Segoe UI, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillText(currentLang === 'tr' ? 'Devam etmek için Ü/U' : 'Press U to resume', canvas.width / 2, canvas.height / 2 + 40);
        return;
    }
    
    const effectiveSpeed = hasSpeedBoost ? Math.floor(GAME_SPEED * 0.65) : GAME_SPEED;
    const timeSinceLastRender = currentTime - lastRenderTime;
    if (timeSinceLastRender < effectiveSpeed) return;
    
    // Biriken gecikmeyi sıfırla (tab değişince büyük jump olmasın)
    lastRenderTime = currentTime - (timeSinceLastRender % effectiveSpeed);
    changingDirection = false;
    
    clearCanvas();
    moveSnake();
    monsterTickCounter = (monsterTickCounter || 0) + 1;
    if (!hasSlowMonster || monsterTickCounter % 2 === 0) moveMonster();
    checkCollision();
    drawFood();
    drawMonster();
    drawSnake();
    updateAndDrawParticles();
    updateAndDrawNotifications();
}


// ── PARTİKÜL SİSTEMİ ────────────────────────────────────────────────────────
let particles = [];
let lastEatenX = 0, lastEatenY = 0;

function spawnParticles(gx, gy) {
    if (gx === 0 && gy === 0) return;
    const cx = gx * gridSize + gridSize / 2;
    const cy = gy * gridSize + gridSize / 2;
    for (let i = 0; i < 8; i++) {
        const angle = (Math.PI * 2 / 8) * i + (Math.random() - 0.5) * 0.5;
        const speed = 1.5 + Math.random() * 2;
        particles.push({
            x: cx, y: cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 1.0,
            color: `hsl(${Math.floor(Math.random() * 60 + 10)}, 100%, 60%)`
        });
    }
}

function updateAndDrawParticles() {
    particles = particles.filter(p => p.life > 0);
    if (particles.length > 30) particles.splice(0, particles.length - 30);
    particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.1;
        p.life -= 0.12;
        const r = Math.max(0.1, 3 * p.life);
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
    });
    ctx.globalAlpha = 1;
}

// ── SES SİSTEMİ ─────────────────────────────────────────────────────────────
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function getAudio() {
    if (!audioCtx) audioCtx = new AudioCtx();
    return audioCtx;
}

function playSound(type) {
    try {
        const ac = getAudio();
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.connect(gain);
        gain.connect(ac.destination);
        if (type === 'eat') {
            osc.frequency.setValueAtTime(520, ac.currentTime);
            osc.frequency.exponentialRampToValueAtTime(880, ac.currentTime + 0.08);
            gain.gain.setValueAtTime(0.15, ac.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.12);
            osc.start(); osc.stop(ac.currentTime + 0.12);
        } else if (type === 'die') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(400, ac.currentTime);
            osc.frequency.exponentialRampToValueAtTime(80, ac.currentTime + 0.4);
            gain.gain.setValueAtTime(0.2, ac.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.4);
            osc.start(); osc.stop(ac.currentTime + 0.4);
        } else if (type === 'kill') {
            osc.type = 'square';
            osc.frequency.setValueAtTime(300, ac.currentTime);
            osc.frequency.exponentialRampToValueAtTime(1200, ac.currentTime + 0.15);
            gain.gain.setValueAtTime(0.15, ac.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.2);
            osc.start(); osc.stop(ac.currentTime + 0.2);
        } else if (type === 'buy') {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(660, ac.currentTime);
            osc.frequency.setValueAtTime(880, ac.currentTime + 0.1);
            gain.gain.setValueAtTime(0.12, ac.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.25);
            osc.start(); osc.stop(ac.currentTime + 0.25);
        }
    } catch(e) {}
}

// ── LİDERBOARD ──────────────────────────────────────────────────────────────
function getLeaderboard() {
    // Offline fallback cache (renderLeaderboard içinde Firebase ile yenilenecek)
    return JSON.parse(localStorage.getItem('snakeLeaderboardCache')) || [];
}

function addToLeaderboard(name, score) {
    // Firebase ana kaynak
    saveLeaderboardToFirebase(name, score);
    // Offline/instant UI için lokal cache'i de güncelle
    const lb = getLeaderboard();
    const existing = lb.findIndex(e => e.name === name);
    if (existing !== -1) {
        if (score <= lb[existing].score) return;
        lb.splice(existing, 1);
    }
    lb.push({ name, score, date: new Date().toLocaleDateString('tr-TR') });
    lb.sort((a, b) => b.score - a.score);
    lb.splice(10);
    localStorage.setItem('snakeLeaderboardCache', JSON.stringify(lb));
}

function clearCanvas() {
    ctx.fillStyle = isDarkMode ? '#0f172a' : '#e2e8f0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawSnake() {
    const skin = getSkinDef();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = gridSize - 2;

    const colors    = skin.colors;
    const isRainbow = skin.id === 'skin_rainbow';
    const isGradient= skin.style === 'gradient';
    const len       = snake.length;

    if (len < 1) return;

    if (isGradient && colors.length > 1 && len > 1) {
        // Gradient: renk gruplarına göre grupla, her renk değişiminde 1 stroke
        // Yılanı max 16 renk bandına böl (performans için)
        const BANDS = Math.min(len - 1, 16);
        const tNow  = isRainbow ? (performance.now() / 1500) % 1 : 0; // performance.now daha hızlı

        // Önce tüm segmentleri hesapla, aynı renkteki ardışıkları birleştir
        let lastColor = null;
        ctx.beginPath();

        for (let i = 0; i < len - 1; i++) {
            if (Math.abs(snake[i].x - snake[i+1].x) > 1 ||
                Math.abs(snake[i].y - snake[i+1].y) > 1) continue;

            const cx1 = snake[i].x   * gridSize + gridSize / 2;
            const cy1 = snake[i].y   * gridSize + gridSize / 2;
            const cx2 = snake[i+1].x * gridSize + gridSize / 2;
            const cy2 = snake[i+1].y * gridSize + gridSize / 2;

            // Rengi bant çözünürlüğüne göre hesapla
            const band  = Math.floor(i / (len - 1) * BANDS);
            const ratio = band / BANDS;
            let color;
            if (isRainbow) {
                color = 'hsl(' + (((ratio + tNow) * 360) % 360) + ',100%,50%)';
            } else {
                const cIdx = ratio * (colors.length - 1);
                const idx1 = Math.floor(cIdx);
                const idx2 = Math.min(idx1 + 1, colors.length - 1);
                color = interpolateColor(colors[idx1], colors[idx2], cIdx - idx1);
            }

            if (color !== lastColor) {
                if (lastColor !== null) ctx.stroke();
                ctx.beginPath();
                ctx.strokeStyle = color;
                lastColor = color;
            }
            ctx.moveTo(cx1, cy1);
            ctx.lineTo(cx2, cy2);
        }
        if (lastColor !== null) ctx.stroke();

    } else {
        // Solid: tek path, tek stroke
        ctx.beginPath();
        for (let i = 0; i < len; i++) {
            const cx = snake[i].x * gridSize + gridSize / 2;
            const cy = snake[i].y * gridSize + gridSize / 2;
            if (i === 0) {
                ctx.moveTo(cx, cy);
            } else if (Math.abs(snake[i-1].x - snake[i].x) > 1 ||
                       Math.abs(snake[i-1].y - snake[i].y) > 1) {
                ctx.moveTo(cx, cy);
            } else {
                ctx.lineTo(cx, cy);
            }
        }
        ctx.strokeStyle = colors[0];
        ctx.stroke();
    }

    const headX = snake[0].x * gridSize;
    const headY = snake[0].y * gridSize;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    let eye1x, eye1y, eye2x, eye2y;
    const eyeRadius = 3;
    const x = headX;
    const y = headY;
    if (dx === 1) { 
        eye1x = x + gridSize - 5; eye1y = y + 6;
        eye2x = x + gridSize - 5; eye2y = y + gridSize - 6;
    } else if (dx === -1) { 
        eye1x = x + 5; eye1y = y + 6;
        eye2x = x + 5; eye2y = y + gridSize - 6;
    } else if (dy === 1) { 
        eye1x = x + 6; eye1y = y + gridSize - 5;
        eye2x = x + gridSize - 6; eye2y = y + gridSize - 5;
    } else { 
        eye1x = x + 6; eye1y = y + 5;
        eye2x = x + gridSize - 6; eye2y = y + 5;
    }
    ctx.arc(eye1x, eye1y, eyeRadius, 0, Math.PI * 2);
    ctx.arc(eye2x, eye2y, eyeRadius, 0, Math.PI * 2);
    ctx.fill();
    
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(eye1x + (dx !== 0 ? dx : 0), eye1y + (dy !== 0 ? dy : 0), 1.5, 0, Math.PI * 2);
    ctx.arc(eye2x + (dx !== 0 ? dx : 0), eye2y + (dy !== 0 ? dy : 0), 1.5, 0, Math.PI * 2);
    ctx.fill();
}

function drawFood() {
    foods.forEach(f => {
        const x = f.x * gridSize;
        const y = f.y * gridSize;
        const centerX = x + gridSize / 2;
        const centerY = y + gridSize / 2;
        
        ctx.fillStyle = '#ef4444'; 
        ctx.beginPath();
        ctx.arc(centerX, centerY + 1, gridSize / 2 - 2, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.fillStyle = '#8b5a2b';
        ctx.beginPath();
        ctx.moveTo(centerX, centerY - gridSize / 2 + 2);
        ctx.lineTo(centerX + 2, centerY - gridSize / 2 - 2);
        ctx.lineTo(centerX, centerY - gridSize / 2 - 2);
        ctx.fill();
        
        ctx.fillStyle = '#22c55e'; 
        if(ctx.ellipse) {
           ctx.beginPath();
           ctx.ellipse(centerX + 4, centerY - gridSize / 2 + 1, 3, 1.5, Math.PI / 4, 0, Math.PI * 2);
           ctx.fill();
        }
    });
}

function moveSnake() {
    let nx = snake[0].x + dx;
    let ny = snake[0].y + dy;
    
    if (hasWallPass) {
        if (nx < 0) nx = tileCount - 1;
        if (nx >= tileCount) nx = 0;
        if (ny < 0) ny = tileCount - 1;
        if (ny >= tileCount) ny = 0;
    }
    
    const head = { x: nx, y: ny };
    snake.unshift(head);
    
    let ateFood = false;
    for (let i = 0; i < foods.length; i++) {
        let distArr = Math.abs(head.x - foods[i].x) + Math.abs(head.y - foods[i].y);
        
        if (distArr === 0 || (hasMagnet && distArr <= magnetRange)) {
            lastEatenX = foods[i].x;
            lastEatenY = foods[i].y;
            playSound('eat');
            addScoreAndMoney(applePoints);
            foods.splice(i, 1);
            ateFood = true;
            break;
        }
    }
    
    if (ateFood) {
        if (!cheatActive) {
            spawnFood(); // Normal modda yeni elma üret
        }
        // Cheat modda elmalar zaten ekranda, sadece silindi - yenisine gerek yok
        // Tüm elmalar biterse yeni set üret
        if (cheatActive && foods.length === 0) spawnFood();
    } else {
        snake.pop();
    }
    
    if (score >= nextMonsterThreshold && !monsterActive) {
        spawnMonster();
        monsterActive = true;
        monsterKilled = false;
    }
}

function checkCollision() {
    const head = snake[0];
    
    if (!hasWallPass) {
        if (head.x < 0 || head.x >= tileCount || head.y < 0 || head.y >= tileCount) {
            handleGameOver();
            return;
        }
    }
    
    for (let i = 1; i < snake.length; i++) {
        if (head.x === snake[i].x && head.y === snake[i].y) {
            if (hasShield && snake.length > 5 && i > 3) {
                snake.length = i; 
                return;
            } else {
                handleGameOver();
                return;
            }
        }
    }
    
    if (monsterActive && !monsterKilled) {
        const mHead = monster[0];
        
        if (head.x === mHead.x && head.y === mHead.y) {
            if (snake.length >= monster.length) {
                killMonster(); 
                return;
            } else {
                handleGameOver(); 
                return;
            }
        }
        
        for (let i = 1; i < monster.length; i++) {
            if (head.x === monster[i].x && head.y === monster[i].y) {
                handleGameOver();
                return;
            }
        }
        
        for (let i = 1; i < snake.length; i++) { 
            if (mHead.x === snake[i].x && mHead.y === snake[i].y) {
                killMonster();
                return;
            }
        }
    }
}

function spawnMonster() {
    let mx, my;
    while(true) {
        mx = Math.floor(Math.random() * tileCount);
        my = Math.floor(Math.random() * tileCount);
        
        let safe = true;
        const dist = Math.abs(mx - snake[0].x) + Math.abs(my - snake[0].y);
        if (dist <= 8) safe = false;
        
        for(let p of snake) {
            if(p.x === mx && p.y === my) safe = false;
        }
        
        if (safe) break;
    }
    
    // Skor arttıkça canavar büyür (min 3, max 8)
    const monsterSize = Math.min(3 + Math.floor(score / 20), 8);
    monster = [{x: mx, y: my}];
    while(monster.length < monsterSize) {
        monster.push({x: mx, y: my});
    }
}

function moveMonster() {
    if (!monsterActive || monsterKilled) return;
    const mHead = monster[0];
    
    const targetFood = cheatActive && foods.length > 0 ? foods[Math.floor(Math.random() * foods.length)] : (foods[0] || { x: tileCount/2, y: tileCount/2 });
    const targetX = targetFood.x;
    const targetY = targetFood.y;
    
    const moves = [
        { dx: 0, dy: -1 },
        { dx: 0, dy: 1 },
        { dx: -1, dy: 0 },
        { dx: 1, dy: 0 }
    ];
    
    let validMoves = [];
    
    moves.forEach(m => {
        let nx = mHead.x + m.dx;
        let ny = mHead.y + m.dy;
        
        if (nx >= 0 && nx < tileCount && ny >= 0 && ny < tileCount) {
             let hitsSelf = false;
             for(let i = 0; i < monster.length - 1; i++) {
                 if(monster[i].x === nx && monster[i].y === ny) hitsSelf = true;
             }
             
             let hitsPlayerBody = false;
             for(let i = 1; i < snake.length; i++) {
                 if(snake[i].x === nx && snake[i].y === ny) hitsPlayerBody = true;
             }
             
             const dist = Math.abs(nx - targetX) + Math.abs(ny - targetY);
             validMoves.push({ x: nx, y: ny, hitsSelf: hitsSelf, hitsPlayerBody: hitsPlayerBody, dist: dist });
        }
    });
    
    if (validMoves.length === 0) {
        validMoves.push({ x: mHead.x, y: mHead.y, hitsSelf: true, hitsPlayerBody: false });
    }
    
    const safeMoves = validMoves.filter(m => !m.hitsSelf && !m.hitsPlayerBody);
    const pool = safeMoves.length > 0 ? safeMoves : validMoves;
    // sort yerine tek geçişte min bul
    let bestMove = pool[0];
    for (let k = 1; k < pool.length; k++) {
        if (pool[k].dist < bestMove.dist) bestMove = pool[k];
    }
    
    const newHead = { x: bestMove.x, y: bestMove.y };
    monster.unshift(newHead);
    
    const fIdx = foods.findIndex(f => f.x === newHead.x && f.y === newHead.y);
    if (fIdx !== -1) {
        foods.splice(fIdx, 1);
        if (!cheatActive || foods.length === 0) spawnFood();
    } else {
        monster.pop();
    }
    
    for (let i = 1; i < monster.length; i++) {
        if (newHead.x === monster[i].x && newHead.y === monster[i].y) {
            killMonster();
            return;
        }
    }
}

function drawMonster() {
    if (!monsterActive || monsterKilled) return;
    
    monster.forEach((part, index) => {
        const x = part.x * gridSize;
        const y = part.y * gridSize;
        
        if (index === 0) {
            ctx.fillStyle = '#9333ea'; 
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(x, y, gridSize, gridSize, 6);
            else ctx.rect(x, y, gridSize, gridSize);
            ctx.fill();
            
            ctx.fillStyle = '#facc15'; 
            ctx.beginPath();
            let mDx = 0, mDy = 0;
            if (monster.length > 1) {
                mDx = part.x - monster[1].x;
                mDy = part.y - monster[1].y;
            } else { mDx = 1; }

            let eye1x, eye1y, eye2x, eye2y;
            const eyeRadius = 3;
            if (mDx > 0) { 
                eye1x = x + gridSize - 5; eye1y = y + 6;
                eye2x = x + gridSize - 5; eye2y = y + gridSize - 6;
            } else if (mDx < 0) { 
                eye1x = x + 5; eye1y = y + 6;
                eye2x = x + 5; eye2y = y + gridSize - 6;
            } else if (mDy > 0) { 
                eye1x = x + 6; eye1y = y + gridSize - 5;
                eye2x = x + gridSize - 6; eye2y = y + gridSize - 5;
            } else { 
                eye1x = x + 6; eye1y = y + 5;
                eye2x = x + gridSize - 6; eye2y = y + 5;
            }
            ctx.arc(eye1x, eye1y, eyeRadius, 0, Math.PI * 2);
            ctx.arc(eye2x, eye2y, eyeRadius, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#ef4444'; 
            ctx.beginPath();
            let pupilDx = mDx > 0 ? 1 : mDx < 0 ? -1 : 0;
            let pupilDy = mDy > 0 ? 1 : mDy < 0 ? -1 : 0;
            ctx.arc(eye1x + pupilDx, eye1y + pupilDy, 1.5, 0, Math.PI * 2);
            ctx.arc(eye2x + pupilDx, eye2y + pupilDy, 1.5, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.fillStyle = index % 2 === 0 ? '#7e22ce' : '#6b21a8'; 
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(x + 1, y + 1, gridSize - 2, gridSize - 2, 8); 
            else ctx.rect(x + 1, y + 1, gridSize - 2, gridSize - 2);
            ctx.fill();
        }
    });
}

function killMonster() {
    monsterKilled = true;
    monsterActive = false;
    sessionMonstersKilled++;
    playSound('kill');
    addScoreAndMoney(monster.length);
    showNotification(currentLang === 'tr' ? 'Canavar Öldürüldü! +' + monster.length : 'Monster Killed! +' + monster.length, '#a855f7');

    // Bir sonraki canavar mevcut skordan 15 puan sonra gelsin
    nextMonsterThreshold = score + 15;

    const tail = snake[snake.length - 1];
    for(let i = 0; i < monster.length; i++) {
        snake.push({...tail});
    }
}

function handleGameOver() {
    // Ekstra can varsa ve henüz kullanılmadıysa canlan
    if (hasExtraLife && !extraLifeUsed) {
        extraLifeUsed = true;
        snake = [snake[0], snake[0], snake[0]];
        isGameOver = false;
        showNotification(currentLang === 'tr' ? 'Ekstra Can Kullanildi!' : 'Extra Life Used!', '#ef4444');
        return;
    }
    isGameOver = true;
    playSound('die');
    if (animationFrameId) window.cancelAnimationFrame(animationFrameId);
    
    if (score > highScore) {
        highScore = score;
        highScoreElement.textContent = highScore;
        saveStoreState();
        showNotification(currentLang === 'tr' ? 'Yeni Rekor! ' + highScore : 'New Record! ' + highScore, '#f59e0b');
    }
    
    finalScoreElement.textContent = score;
    earnedMoneyElement.textContent = currentRunMoney;

    // İstatistikleri kaydet
    const st = loadStats();
    st.totalGames++;
    st.totalApples += sessionApples;
    st.totalMoney  += currentRunMoney;
    st.totalMonstersKilled += sessionMonstersKilled;
    st.maxSnakeLen  = Math.max(st.maxSnakeLen, snake.length);
    st.totalPlayTime += Math.floor((performance.now() - gameStartTime) / 1000);
    // Son 5 oyun skorunu kaydet
    if (!st.recentScores) st.recentScores = [];
    st.recentScores.unshift({ score: score, date: new Date().toLocaleDateString('tr-TR') });
    if (st.recentScores.length > 5) st.recentScores.pop();
    saveStats(st);
    
    // Para ve skoru kaydet
    saveStoreState();

    // Liderboard'a ekle - sadece giriş yapmış kullanıcılar
    if (currentUser) {
        addToLeaderboard(currentUser, score);
    }

    gameOverScreen.classList.remove('hidden');
}

function startGame() {
    gameOverScreen.classList.add('hidden');
    
    initGame();
    gameStarted = true;
    
    if (animationFrameId) window.cancelAnimationFrame(animationFrameId);
    lastRenderTime = performance.now();
    animationFrameId = window.requestAnimationFrame(gameLoop);
}

menuPlayBtn.addEventListener('click', () => {
    mainMenuScreen.classList.remove('active');
    gameScreen.classList.remove('hidden');
    gameScreen.classList.add('active');
    startGame();
});

menuStoreBtn.addEventListener('click', () => {
    mainMenuScreen.classList.remove('active');
    storeScreen.classList.remove('hidden');
    storeScreen.classList.add('active');
    renderStore();
});

storeBackBtn.addEventListener('click', () => {
    storeScreen.classList.remove('active');
    storeScreen.classList.add('hidden');
    mainMenuScreen.classList.add('active');
});

gameToMenuBtn.addEventListener('click', () => {
    gameScreen.classList.remove('active');
    gameScreen.classList.add('hidden');
    gameOverScreen.classList.add('hidden');
    mainMenuScreen.classList.add('active');
});

restartBtn.addEventListener('click', startGame);

accountBtn.addEventListener('click', () => {
    accountError.style.display = 'none';
    usernameInput.value = '';
    passwordInput.value = '';
    accountModal.classList.remove('hidden');
});

closeAccountBtn.addEventListener('click', () => {
    accountModal.classList.add('hidden');
});

logoutBtn.addEventListener('click', () => {
    currentUser = null;
    localStorage.removeItem('snakeCurrentUser');
    loadUserState();
});

loginSubmitBtn.addEventListener('click', handleLogin);
passwordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleLogin();
});

function loadAccountFromFirebaseAsync(username) {
    return new Promise(resolve => loadAccountFromFirebase(username, resolve));
}

async function handleLogin() {
    const user = usernameInput.value.trim();
    const pass = passwordInput.value;
    const t = translations[currentLang];

    if (!user || user.length < 3) {
        accountError.textContent = currentLang === 'tr' ? 'Kullanıcı adı en az 3 karakter olmalı!' : 'Username must be at least 3 characters!';
        accountError.style.display = 'block';
        return;
    }
    if (!isValidUsernameKey(user)) {
        accountError.textContent = currentLang === 'tr'
            ? 'Kullanıcı adı sadece harf/rakam/_ içermeli (3-20).'
            : 'Username can only contain letters/numbers/_ (3-20).';
        accountError.style.display = 'block';
        return;
    }
    if (!pass || pass.length < 4) {
        accountError.textContent = currentLang === 'tr' ? 'Şifre en az 4 karakter olmalı!' : 'Password must be at least 4 characters!';
        accountError.style.display = 'block';
        return;
    }

    loginSubmitBtn.disabled = true;
    loginSubmitBtn.textContent = '...';

    try {
        const passHash = await sha256Hex(pass);

        // Firebase'den tekil hesap oku
        const existingAcc = fbAvailable() ? await loadAccountFromFirebaseAsync(user) : (accounts[user] || null);

        if (existingAcc) {
            const acc = ensureAccountShape(existingAcc);

            // Geriye dönük uyumluluk: eski plaintext password varsa ilk girişte hash'e taşı
            if (acc.password && !acc.passwordHash) {
                acc.passwordHash = await sha256Hex(String(acc.password));
                delete acc.password;
                if (fbAvailable()) saveAccountToFirebase(user, acc);
            }

            if (acc.passwordHash === passHash) {
                accounts[user] = acc;
                // Offline yedek
                localStorage.setItem('snakeAccounts', JSON.stringify(accounts));

                currentUser = user;
                localStorage.setItem('snakeCurrentUser', user);
                loadUserState();
                accountModal.classList.add('hidden');
            } else {
                accountError.textContent = t.wrongPassword;
                accountError.style.display = 'block';
            }
        } else {
            // Yeni hesap oluştur
            const newAcc = ensureAccountShape({
                passwordHash: passHash,
                money: 0,
                unlockedItems: ['skin_default'],
                equippedSkin: 'skin_default',
                highScore: 0,
                disabledPowers: [],
                stats: defaultStats()
            });

            accounts[user] = newAcc;
            if (fbAvailable()) saveAccountToFirebase(user, newAcc);
            localStorage.setItem('snakeAccounts', JSON.stringify(accounts));

            currentUser = user;
            localStorage.setItem('snakeCurrentUser', user);
            loadUserState();
            accountModal.classList.add('hidden');
        }
    } finally {
        loginSubmitBtn.disabled = false;
        loginSubmitBtn.textContent = t.loginSubmit;
    }
}

document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    const isMovKey = ['arrowup','arrowdown','arrowleft','arrowright','w','a','s','d'].includes(key);

    // Sayfa kaydırmayı engelle (sadece oyun aktifken)
    if (isMovKey && gameStarted && !isGameOver) {
        e.preventDefault();
    }
    if (e.code === 'Space' && gameStarted) {
        e.preventDefault();
    }

    // Space ile yeniden başlat
    if (e.code === 'Space' && isGameOver) {
        startGame();
        return;
    }

    // Duraklat: Ü veya U
    if (key === 'ü' || key === 'u') {
        if (gameStarted && !isGameOver) isPaused = !isPaused;
        return;
    }

    // Cheat kodu buffer
    if (gameStarted && !isGameOver) {
        keyBuffer.push(key);
        if (keyBuffer.length > CHEAT_CODE.length) keyBuffer.shift();
        if (keyBuffer.join('') === CHEAT_CODE.join('')) {
            activateCheat();
            keyBuffer = [];
        }
    }

    // Oyun aktif değilse veya bitti / duraklatıldıysa yön işleme
    if (!gameStarted || isGameOver || isPaused || changingDirection) return;

    const goingUp    = dy === -1;
    const goingDown  = dy === 1;
    const goingRight = dx === 1;
    const goingLeft  = dx === -1;

    let oldDx = dx;
    let oldDy = dy;

    switch (key) {
        case 'arrowup':    case 'w': if (!goingDown)  { dx = 0;  dy = -1; } break;
        case 'arrowdown':  case 's': if (!goingUp)    { dx = 0;  dy = 1;  } break;
        case 'arrowleft':  case 'a': if (!goingRight) { dx = -1; dy = 0;  } break;
        case 'arrowright': case 'd': if (!goingLeft)  { dx = 1;  dy = 0;  } break;
    }

    if (dx !== oldDx || dy !== oldDy) changingDirection = true;
});

applyLanguage();

// ============================================================
// ADMIN PANEL
// ============================================================
const ADMIN_PASSWORD = 'Erenmessi5454';

const adminOpenBtn       = document.getElementById('adminOpenBtn');
const adminPasswordModal = document.getElementById('adminPasswordModal');
const adminPasswordInput = document.getElementById('adminPasswordInput');
const adminPasswordError = document.getElementById('adminPasswordError');
const adminPasswordSubmit= document.getElementById('adminPasswordSubmit');
const adminPasswordClose = document.getElementById('adminPasswordClose');

const adminPanelModal    = document.getElementById('adminPanelModal');
const adminPanelClose    = document.getElementById('adminPanelClose');
const adminUserInput     = document.getElementById('adminUserInput');
const adminSearchUserBtn = document.getElementById('adminSearchUserBtn');
const adminNoUser        = document.getElementById('adminNoUser');
const adminUserInfo      = document.getElementById('adminUserInfo');
const adminStatMoney     = document.getElementById('adminStatMoney');
const adminStatHighScore = document.getElementById('adminStatHighScore');
const adminStatSkins     = document.getElementById('adminStatSkins');
const adminStatPowers    = document.getElementById('adminStatPowers');
const adminStatEquipped  = document.getElementById('adminStatEquipped');
const adminEditMoney     = document.getElementById('adminEditMoney');
const adminEditHighScore = document.getElementById('adminEditHighScore');
const adminSuccessMsg    = document.getElementById('adminSuccessMsg');
const adminAllUsersList  = document.getElementById('adminAllUsersList');

adminOpenBtn.addEventListener('click', () => {
    adminPasswordInput.value = '';
    adminPasswordError.style.display = 'none';
    adminPasswordModal.classList.remove('hidden');
    setTimeout(() => adminPasswordInput.focus(), 100);
});

adminPasswordClose.addEventListener('click', () => {
    adminPasswordModal.classList.add('hidden');
});

adminPasswordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') checkAdminPassword();
});

adminPasswordSubmit.addEventListener('click', checkAdminPassword);

function checkAdminPassword() {
    if (adminPasswordInput.value === ADMIN_PASSWORD) {
        adminPasswordModal.classList.add('hidden');
        openAdminPanel();
    } else {
        adminPasswordError.style.display = 'block';
        adminPasswordInput.value = '';
        adminPasswordInput.focus();
    }
}

function openAdminPanel() {
    adminSuccessMsg.style.display = 'none';
    adminUserInput.value = '';
    adminUserInfo.classList.add('hidden');
    adminNoUser.style.display = 'none';
    adminCurrentUser = null;
    adminPanelModal.classList.remove('hidden');
    loadAccountsFromFirebase((fbAccounts) => {
        if (fbAccounts && typeof fbAccounts === 'object') {
            accounts = fbAccounts;
            localStorage.setItem('snakeAccounts', JSON.stringify(accounts));
        }
        adminRenderAllUsers();
    });
    setTimeout(() => adminUserInput.focus(), 100);
}

adminPanelClose.addEventListener('click', () => {
    adminPanelModal.classList.add('hidden');
});

adminSearchUserBtn.addEventListener('click', adminSearchUser);
adminUserInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') adminSearchUser();
});

function adminSearchUser() {
    const u = adminUserInput.value.trim();
    if (!u) return;
    if (accounts[u]) {
        adminCurrentUser = u;
        adminNoUser.style.display = 'none';
        adminShowSelectedUser();
    } else {
        adminCurrentUser = null;
        adminUserInfo.classList.add('hidden');
        adminNoUser.style.display = 'block';
    }
}

function adminRenderAllUsers() {
    adminAllUsersList.innerHTML = '';
    const usernames = Object.keys(accounts);
    if (usernames.length === 0) {
        adminAllUsersList.innerHTML = '<p style="color:var(--text-secondary);font-size:0.85rem;">Henüz kayıtlı kullanıcı yok.</p>';
        return;
    }
    usernames.forEach(u => {
        const acc = ensureAccountShape(accounts[u]);
        const powers = (acc.unlockedItems || []).filter(i => i.startsWith('power_')).length;
        const skins  = (acc.unlockedItems || []).filter(i => i.startsWith('skin_')).length;
        const row = document.createElement('div');
        row.className = 'admin-user-row';
        row.style.cursor = 'pointer';
        row.title = 'Tıkla: seç';
        row.innerHTML = `
            <span class="admin-user-name"> ${u}</span>
            <span class="admin-user-meta"> ${acc.money || 0} &nbsp;|&nbsp;  ${acc.highScore || 0} &nbsp;|&nbsp;  ${skins} skin &nbsp;|&nbsp;  ${powers} güç</span>
        `;
        row.addEventListener('click', () => {
            adminUserInput.value = u;
            adminCurrentUser = u;
            adminNoUser.style.display = 'none';
            adminShowSelectedUser();
        });
        adminAllUsersList.appendChild(row);
    });
}

let adminCurrentUser = null;

function adminShowSelectedUser() {
    const u = adminCurrentUser;
    if (!u) { adminUserInfo.classList.add('hidden'); return; }

    const acc  = accounts[u] ? ensureAccountShape(accounts[u]) : null;
    if (!acc) { adminUserInfo.classList.add('hidden'); return; }

    const powers   = (acc.unlockedItems || []).filter(i => i.startsWith('power_'));
    const skinsList= (acc.unlockedItems || []).filter(i => i.startsWith('skin_'));
    const skinDef  = STORE_ITEMS.find(s => s.id === (acc.equippedSkin || 'skin_default'));
    const skinName = skinDef ? skinDef.name : acc.equippedSkin;

    adminStatMoney.textContent     = acc.money || 0;
    adminStatHighScore.textContent = acc.highScore || 0;
    adminStatSkins.textContent     = skinsList.length;
    adminStatPowers.textContent    = powers.length;
    adminStatEquipped.textContent  = skinName;

    adminEditMoney.value     = acc.money || 0;
    adminEditHighScore.value = acc.highScore || 0;

    adminUserInfo.classList.remove('hidden');
    adminSuccessMsg.style.display = 'none';
}

window.adminSetValue = function(field) {
    const u = adminCurrentUser;
    if (!u) return;
    if (!accounts[u]) return;
    accounts[u] = ensureAccountShape(accounts[u]);

    if (field === 'money') {
        const val = parseInt(adminEditMoney.value) || 0;
        accounts[u].money = val;
        // Eğer aktif kullanıcıysa anlık güncelle
        if (currentUser === u) {
            globalMoney = val;
            moneyDisplay.textContent = val;
            if (storeMoneyDisplay) storeMoneyDisplay.textContent = val;
        }
    } else if (field === 'highScore') {
        const val = parseInt(adminEditHighScore.value) || 0;
        accounts[u].highScore = val;
        if (currentUser === u) {
            highScore = val;
            highScoreElement.textContent = val;
        }
    }

    localStorage.setItem('snakeAccounts', JSON.stringify(accounts));
    saveAccountToFirebase(u, accounts[u]);
    adminShowSelectedUser();
    adminRenderAllUsers();
    showAdminSuccess();
};

window.adminUnlockAll = function() {
    const u = adminCurrentUser;
    if (!u) return;
    if (!accounts[u]) return;
    accounts[u] = ensureAccountShape(accounts[u]);

    accounts[u].unlockedItems = STORE_ITEMS.map(i => i.id);
    localStorage.setItem('snakeAccounts', JSON.stringify(accounts));
    saveAccountToFirebase(u, accounts[u]);

    if (currentUser === u) {
        unlockedItems = [...accounts[u].unlockedItems];
    }

    adminShowSelectedUser();
    adminRenderAllUsers();
    showAdminSuccess();
};

window.adminResetUser = function() {
    const u = adminCurrentUser;
    if (!u) return;
    if (!confirm(`"${u}" kullanıcısının tüm verileri sıfırlanacak. Emin misin?`)) return;

    const hash = accounts[u] ? accounts[u].passwordHash : '';
    accounts[u] = ensureAccountShape({
        passwordHash: hash,
        money: 0,
        unlockedItems: ['skin_default'],
        equippedSkin: 'skin_default',
        highScore: 0,
        disabledPowers: [],
        stats: defaultStats()
    });
    localStorage.setItem('snakeAccounts', JSON.stringify(accounts));
    saveAccountToFirebase(u, accounts[u]);

    if (currentUser === u) {
        globalMoney = 0;
        unlockedItems = ['skin_default'];
        equippedSkin = 'skin_default';
        highScore = 0;
        moneyDisplay.textContent = 0;
        highScoreElement.textContent = 0;
    }

    adminShowSelectedUser();
    adminRenderAllUsers();
    showAdminSuccess();
};

window.adminDeleteUser = function() {
    const u = adminCurrentUser;
    if (!u) return;
    if (!confirm(`"${u}" kullanıcısı tamamen silinecek. Emin misin?`)) return;

    delete accounts[u];
    localStorage.setItem('snakeAccounts', JSON.stringify(accounts));
    deleteAccountFromFirebase(u);

    if (currentUser === u) {
        currentUser = null;
        localStorage.removeItem('snakeCurrentUser');
        loadUserState();
    }

    adminRenderAllUsers();
    showAdminSuccess();
};

function showAdminSuccess() {
    adminSuccessMsg.style.display = 'block';
    setTimeout(() => { adminSuccessMsg.style.display = 'none'; }, 2000);
}

// ── ÇEVİRİLER: yeni butonlar ─────────────────────────────────────────────────
(function() {
    const extra_tr = {
        leaderBtn: " Liderboard", statsBtn: " İstatistikler",
        leaderTitle: "Liderboard", statsTitle: "İstatistikler",
        close: "Kapat",
        stat_games: "Toplam Oyun", stat_apples: "Yenilen Elma",
        stat_money: "Kazanılan Para", stat_monsters: "Öldürülen Canavar",
        stat_maxlen: "En Uzun Yılan", stat_time: "Toplam Süre"
    };
    const extra_en = {
        leaderBtn: " Leaderboard", statsBtn: " Statistics",
        leaderTitle: "Leaderboard", statsTitle: "Statistics",
        close: "Close",
        stat_games: "Total Games", stat_apples: "Apples Eaten",
        stat_money: "Coins Earned", stat_monsters: "Monsters Killed",
        stat_maxlen: "Longest Snake", stat_time: "Total Time"
    };
    Object.assign(translations.tr, extra_tr);
    Object.assign(translations.en, extra_en);
})();

// ── LİDERBOARD UI ────────────────────────────────────────────────────────────
const leaderboardModal = document.getElementById('leaderboardModal');
const leaderboardList  = document.getElementById('leaderboardList');
const leaderCloseBtn   = document.getElementById('leaderCloseBtn');
const menuLeaderBtn    = document.getElementById('menuLeaderBtn');

menuLeaderBtn.addEventListener('click', () => {
    renderLeaderboard();
    leaderboardModal.classList.remove('hidden');
});
leaderCloseBtn.addEventListener('click', () => leaderboardModal.classList.add('hidden'));

function renderLeaderboard() {
    const renderFromList = (lb) => {
        leaderboardList.innerHTML = '';
        if (lb.length === 0) {
            leaderboardList.innerHTML = '<p style="color:var(--text-secondary);text-align:center;">Henüz kayıt yok.</p>';
            return;
        }
        const medals = ['1.', '2.', '3.'];
        lb.forEach((entry, i) => {
            const isMe = currentUser && entry.name === currentUser;
            const row = document.createElement('div');
            row.className = 'lb-row';
            if (isMe) {
                row.style.background = 'rgba(37,99,235,0.15)';
                row.style.borderColor = 'var(--accent-color)';
                row.style.fontWeight  = 'bold';
            }
            row.innerHTML = `
                <span class="lb-rank" style="${i < 3 ? 'color:#f59e0b' : ''}">${medals[i] || (i + 1) + '.'}</span>
                <span class="lb-name">${entry.name}${isMe ? ' <span style="font-size:0.75rem;color:var(--accent-color)">(Sen)</span>' : ''}</span>
                <span class="lb-score">${entry.score}</span>
                <span class="lb-date">${entry.date || ''}</span>
            `;
            leaderboardList.appendChild(row);
        });
    };

    const lb = getLeaderboard();
    // Önce cache'i hızlı göster
    renderFromList(lb);

    // Sonra Firebase'den güncel veriyi çek
    loadLeaderboardFromFirebase(function(remoteLb) {
        localStorage.setItem('snakeLeaderboardCache', JSON.stringify(remoteLb));
        renderFromList(remoteLb);
    });
}

// ── İSTATİSTİK UI ────────────────────────────────────────────────────────────
const statsModal    = document.getElementById('statsModal');
const statsContent  = document.getElementById('statsContent');
const statsCloseBtn = document.getElementById('statsCloseBtn');
const menuStatsBtn  = document.getElementById('menuStatsBtn');

menuStatsBtn.addEventListener('click', () => {
    renderStats();
    statsModal.classList.remove('hidden');
});
statsCloseBtn.addEventListener('click', () => statsModal.classList.add('hidden'));

function renderStats() {
    const st = loadStats();
    const t  = translations[currentLang];
    const mins = Math.floor(st.totalPlayTime / 60);
    const secs = st.totalPlayTime % 60;
    const timeStr = mins > 0 ? `${mins}dk ${secs}sn` : `${secs}sn`;

    const rows = [
        [t.stat_games,    st.totalGames],
        [t.stat_apples,   st.totalApples],
        [t.stat_money,    st.totalMoney + ' '],
        [t.stat_monsters, st.totalMonstersKilled],
        [t.stat_maxlen,   st.maxSnakeLen],
        [t.stat_time,     timeStr]
    ];

    statsContent.innerHTML = rows.map(([label, val]) => `
        <div class="stat-row">
            <span class="stat-label">${label}</span>
            <span class="stat-value">${val}</span>
        </div>
    `).join('');

    // Son 5 oyun
    if (st.recentScores && st.recentScores.length > 0) {
        const title = currentLang === 'tr' ? 'Son 5 Oyun' : 'Last 5 Games';
        let html = `<div style="margin-top:1rem;font-weight:bold;font-size:0.85rem;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:0.4rem;">${title}</div>`;
        st.recentScores.forEach((r, i) => {
            html += `<div class="stat-row">
                <span class="stat-label">#${i + 1} &nbsp;<span style="font-size:0.78rem;color:var(--text-secondary)">${r.date}</span></span>
                <span class="stat-value">${r.score}</span>
            </div>`;
        });
        statsContent.innerHTML += html;
    }
}

// ── MOBİL KONTROLLER ─────────────────────────────────────────────────────────
const mobileControls = document.getElementById('mobileControls');

// Dokunmatik cihaz tespiti
function isTouchDevice() {
    return ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
}

function showMobileControls(show) {
    if (show) mobileControls.classList.remove('hidden');
    else mobileControls.classList.add('hidden');
}

// Oyun başlayınca mobil kontrolleri göster
const origMenuPlayBtn = document.getElementById('menuPlayBtn');
origMenuPlayBtn.addEventListener('click', () => {
    if (isTouchDevice()) showMobileControls(true);
});

document.getElementById('gameToMenuBtn').addEventListener('click', () => {
    showMobileControls(false);
});

function mobileMove(dir) {
    if (!gameStarted || isGameOver || isPaused || changingDirection) return;
    const goingUp = dy === -1, goingDown = dy === 1;
    const goingRight = dx === 1, goingLeft = dx === -1;
    let oldDx = dx, oldDy = dy;
    if (dir === 'up'    && !goingDown)  { dx = 0;  dy = -1; }
    if (dir === 'down'  && !goingUp)    { dx = 0;  dy = 1;  }
    if (dir === 'left'  && !goingRight) { dx = -1; dy = 0;  }
    if (dir === 'right' && !goingLeft)  { dx = 1;  dy = 0;  }
    if (dx !== oldDx || dy !== oldDy) changingDirection = true;
}

document.getElementById('mbUp').addEventListener('click',    () => mobileMove('up'));
document.getElementById('mbDown').addEventListener('click',  () => mobileMove('down'));
document.getElementById('mbLeft').addEventListener('click',  () => mobileMove('left'));
document.getElementById('mbRight').addEventListener('click', () => mobileMove('right'));

// Swipe desteği
let touchStartX = 0, touchStartY = 0;
canvas.addEventListener('touchstart', e => {
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    e.preventDefault();
}, { passive: false });

canvas.addEventListener('touchend', e => {
    const dx2 = e.changedTouches[0].clientX - touchStartX;
    const dy2 = e.changedTouches[0].clientY - touchStartY;
    const absDx = Math.abs(dx2), absDy = Math.abs(dy2);
    if (Math.max(absDx, absDy) < 20) return; // çok kısa swipe yok say
    if (absDx > absDy) mobileMove(dx2 > 0 ? 'right' : 'left');
    else               mobileMove(dy2 > 0 ? 'down'  : 'up');
    e.preventDefault();
}, { passive: false });

// Dil değişince liderboard/stats yenile
const origApplyLang = applyLanguage;
// applyLanguage zaten var, sadece renderları tetikle
document.getElementById('langToggleBtn').addEventListener('click', () => {
    if (!statsModal.classList.contains('hidden')) renderStats();
    if (!leaderboardModal.classList.contains('hidden')) renderLeaderboard();
});

// ── SKİN ÖNİZLEME ────────────────────────────────────────────────────────────
// Küçük canvas overlay - seçilen skini yılan şeklinde gösterir
(function() {
    // Overlay elementi oluştur
    const overlay = document.createElement('div');
    overlay.id = 'skinPreviewOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:20000;display:flex;justify-content:center;align-items:center;display:none;';
    overlay.innerHTML = `
        <div style="background:var(--panel-bg);border:2px solid var(--accent-color);border-radius:14px;padding:1.5rem;text-align:center;max-width:280px;width:90%;">
            <p id="skinPreviewName" style="font-weight:bold;font-size:1.1rem;color:var(--text-primary);margin-bottom:0.8rem;"></p>
            <canvas id="skinPreviewCanvas" width="200" height="60" style="border-radius:8px;background:#1e293b;display:block;margin:0 auto 1rem;"></canvas>
            <button onclick="document.getElementById('skinPreviewOverlay').style.display='none'" 
                    class="secondary-btn" style="width:100%;">${translations[currentLang] && translations[currentLang].close || 'Kapat'}</button>
        </div>
    `;
    document.body.appendChild(overlay);

    window.previewSkin = function(skinId) {
        const skin = STORE_ITEMS.find(s => s.id === skinId);
        if (!skin) return;

        const t = translations[currentLang];
        document.getElementById('skinPreviewName').textContent = t[skinId + '_name'] || skin.name;

        const pCanvas = document.getElementById('skinPreviewCanvas');
        const pCtx    = pCanvas.getContext('2d');
        pCtx.clearRect(0, 0, pCanvas.width, pCanvas.height);
        pCtx.fillStyle = '#1e293b';
        pCtx.fillRect(0, 0, pCanvas.width, pCanvas.height);

        // Yılan gibi kıvrımlı bir path çiz
        const seg = 16;
        const path = [];
        for (let i = 0; i < 10; i++) {
            path.push({ x: 20 + i * seg, y: 30 + Math.sin(i * 0.8) * 14 });
        }

        pCtx.lineCap  = 'round';
        pCtx.lineJoin = 'round';
        pCtx.lineWidth = 12;

        const colors = skin.colors;
        const isRainbow = skin.id === 'skin_rainbow';

        if (skin.style === 'gradient' && colors.length > 1) {
            let lastColor = null;
            pCtx.beginPath();
            for (let i = 0; i < path.length - 1; i++) {
                const ratio = i / (path.length - 1);
                let color;
                if (isRainbow) {
                    color = 'hsl(' + (ratio * 360) + ',100%,55%)';
                } else {
                    const cIdx = ratio * (colors.length - 1);
                    const idx1 = Math.floor(cIdx);
                    const idx2 = Math.min(idx1 + 1, colors.length - 1);
                    color = interpolateColor(colors[idx1], colors[idx2], cIdx - idx1);
                }
                if (color !== lastColor) {
                    if (lastColor) pCtx.stroke();
                    pCtx.beginPath();
                    pCtx.strokeStyle = color;
                    lastColor = color;
                }
                pCtx.moveTo(path[i].x, path[i].y);
                pCtx.lineTo(path[i + 1].x, path[i + 1].y);
            }
            if (lastColor) pCtx.stroke();
        } else {
            pCtx.beginPath();
            pCtx.strokeStyle = colors[0];
            path.forEach((p, i) => { i === 0 ? pCtx.moveTo(p.x, p.y) : pCtx.lineTo(p.x, p.y); });
            pCtx.stroke();
        }

        // Göz
        pCtx.fillStyle = '#fff';
        pCtx.beginPath();
        pCtx.arc(path[0].x + 4, path[0].y - 3, 3, 0, Math.PI * 2);
        pCtx.fill();
        pCtx.fillStyle = '#000';
        pCtx.beginPath();
        pCtx.arc(path[0].x + 5, path[0].y - 3, 1.5, 0, Math.PI * 2);
        pCtx.fill();

        overlay.style.display = 'flex';
    };

    // Overlay'e tıklayınca kapat
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.style.display = 'none';
    });
})();
