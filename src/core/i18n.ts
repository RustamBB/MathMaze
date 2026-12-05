export type Lang = 'uz' | 'en';

const uz = {
  'app.title': 'MathMaze',
  'app.tagline': "Qorong'i labirint. Bitta chiroq. Eslab qolgan sonlaring — ortga yo'l.",
  'menu.play': "O'ynash",
  'menu.continue': 'Davom etish ({n}-bosqich)',
  'menu.levels': 'Bosqichlar',
  'menu.settings': 'Sozlamalar',
  'menu.howto': "Qanday o'ynaladi",
  'menu.back': 'Orqaga',
  'levels.title': 'Bosqichni tanlang',
  'levels.endless': 'Cheksiz',
  'settings.title': 'Sozlamalar',
  'settings.lang': 'Til',
  'settings.memory': 'Xotira rejimi',
  'settings.memory.easy': "Oson — ko'rilgan sonlar ro'yxati ko'rinadi",
  'settings.memory.hard': "Qiyin — hamma narsani yodda saqlang",
  'settings.sound': 'Ovoz',
  'settings.on': 'Yoqilgan',
  'settings.off': "O'chirilgan",
  'settings.reset': "Natijalarni o'chirish",
  'settings.resetConfirm': "Barcha natijalar o'chirilsinmi?",
  'howto.title': "Qanday o'ynaladi",
  'howto.body': [
    "Siz qorong'i labirintdagi sayohatchisiz. Qo'lingizda faqat chiroq bor.",
    "<b>Yurish:</b> WASD yoki strelkalar. Telefonda — ekranning chap tomonini suring.",
    "<b>Chiroq:</b> sichqoncha bilan yo'naltiring. F — yoqish/o'chirish. Batareya tugab boradi!",
    "<b>Darvozalar:</b> darvozadan oldinga o'tganingizda unda son yonadi. <b>Uni eslab qoling.</b>",
    "<b>Ortga qaytish:</b> darvoza orqa tomondan yopiq. Ochish uchun o'sha son bilan bog'liq misolni yeching.",
    "<b>Chiqish:</b> chiqish eshigi yo'ldagi darvoza sonlaridan tuzilgan kodni so'raydi.",
    "<b>Mehrob:</b> misol yeching — batareya to'ladi. Yo'lda batareyalarni ham yig'ing.",
    "<b>Soyalar:</b> yorug'likdan qo'rqishadi. Chiroqni ularga qarating.",
  ],
  'hud.level': '{n}-bosqich',
  'hud.memory': 'Xotira',
  'hud.interact': 'E — ochish',
  'hud.paused': 'Pauza',
  'pause.resume': 'Davom etish',
  'pause.restart': 'Qaytadan',
  'pause.menu': 'Bosh menyu',
  'puzzle.gate.title': 'Yopiq darvoza',
  'puzzle.exit.title': 'Chiqish eshigi',
  'puzzle.shrine.title': 'Qadimiy mehrob',
  'puzzle.ok': 'Tasdiqlash',
  'puzzle.cancel': 'Yopish',
  'puzzle.hint': "Eslatma (−25% batareya)",
  'puzzle.hintShown': 'Darvozadagi son: {n}',
  'puzzle.wrong': "Noto'g'ri! {cost}",
  'puzzle.wrong.battery': '−15% batareya',
  'puzzle.wrong.heart': '−1 yurak',
  'puzzle.attempts': 'Urinishlar qoldi: {n}',
  'q.recall': 'Bu darvozadan o\'tganda qaysi son yongan edi?',
  'q.add': 'Darvozadagi son + {a} = ?',
  'q.sub': 'Darvozadagi son − {a} = ?',
  'q.mul': 'Darvozadagi son × {a} = ?',
  'q.mulAdd': 'Darvozadagi son × {a} + {b} = ?',
  'q.square': '(Darvozadagi son)² − {a} = ?',
  'q.half': 'Darvozadagi sonning ikki baravari + {a} = ?',
  'q.exit.last': 'Kod: oxirgi darvozadagi son',
  'q.exit.sum': "Kod: yo'ldagi {n} ta darvoza sonlarining yig'indisi",
  'q.exit.firstLast': 'Kod: birinchi va oxirgi darvoza sonlarining ko\'paytmasi',
  'q.exit.maxMin': "Kod: eng katta va eng kichik darvoza sonlari ayirmasi",
  'q.exit.open': 'Eshik ochiq!',
  'q.shrine': 'Misolni yeching va chiroqni to\'ldiring:',
  'toast.reveal': 'Darvoza soni: {n} — eslab qoling!',
  'toast.battery': '+{n}% batareya',
  'toast.shrine': "Mehrob chiroqni to'ldirdi!",
  'toast.shrineUsed': "Mehrob so'ndi",
  'toast.hurt': 'Soya tegdi! −1 yurak',
  'toast.noBattery': 'Batareya tugadi...',
  'toast.firstGate': "Darvozadan o'tdingiz. Endi orqaga qaytish uchun shu son kerak bo'ladi.",
  'toast.backside': "Darvoza yopiq. Ochish uchun yaqinlashib E bosing.",
  'toast.welcome': "Chiqishni toping. Chiroqni sichqoncha bilan yo'naltiring.",
  'toast.exitSeen': 'Chiqish eshigi topildi!',
  'complete.title': "Bosqich o'tildi!",
  'complete.time': 'Vaqt: {t}',
  'complete.mistakes': 'Xatolar: {n}',
  'complete.recalled': 'Eslangan sonlar: {n}',
  'complete.next': 'Keyingi bosqich',
  'complete.retry': 'Qaytadan',
  'complete.menu': 'Menyu',
  'gameover.title': "Chiroq so'ndi...",
  'gameover.body': 'Yuraklar tugadi. Yana urinib ko\'ring!',
  'shape.square': "To'rtburchak zallar",
  'shape.hex': 'Asal uyalari',
  'shape.triangle': "Uchburchak g'orlar",
  'shape.polar': 'Doira minorasi',
  'touch.light': 'Chiroq',
  'touch.act': 'E',
};

export type MessageKey = keyof typeof uz;
type Dict = { [K in MessageKey]: (typeof uz)[K] extends string[] ? string[] : string };

const en: Dict = {
  'app.title': 'MathMaze',
  'app.tagline': 'A dark maze. One flashlight. The numbers you remember are your way back.',
  'menu.play': 'Play',
  'menu.continue': 'Continue (level {n})',
  'menu.levels': 'Levels',
  'menu.settings': 'Settings',
  'menu.howto': 'How to play',
  'menu.back': 'Back',
  'levels.title': 'Choose a level',
  'levels.endless': 'Endless',
  'settings.title': 'Settings',
  'settings.lang': 'Language',
  'settings.memory': 'Memory mode',
  'settings.memory.easy': 'Easy — a list of seen numbers is shown',
  'settings.memory.hard': 'Hard — keep everything in your head',
  'settings.sound': 'Sound',
  'settings.on': 'On',
  'settings.off': 'Off',
  'settings.reset': 'Reset progress',
  'settings.resetConfirm': 'Erase all progress?',
  'howto.title': 'How to play',
  'howto.body': [
    'You are a traveller lost in a dark maze. All you have is a flashlight.',
    '<b>Move:</b> WASD or arrow keys. On a phone, drag on the left side of the screen.',
    '<b>Flashlight:</b> aim with the mouse. F toggles it. The battery drains!',
    '<b>Gates:</b> when you pass a gate forward, a number lights up on it. <b>Remember it.</b>',
    '<b>Going back:</b> gates are locked from behind. Solve a problem about that number to open them.',
    '<b>Exit:</b> the exit door asks for a code built from the gate numbers on the way.',
    '<b>Shrines:</b> solve a problem to refill the battery. Pick up batteries too.',
    '<b>Shadows:</b> they fear light. Point the flashlight at them.',
  ],
  'hud.level': 'Level {n}',
  'hud.memory': 'Memory',
  'hud.interact': 'E — open',
  'hud.paused': 'Paused',
  'pause.resume': 'Resume',
  'pause.restart': 'Restart',
  'pause.menu': 'Main menu',
  'puzzle.gate.title': 'Locked gate',
  'puzzle.exit.title': 'Exit door',
  'puzzle.shrine.title': 'Ancient shrine',
  'puzzle.ok': 'Submit',
  'puzzle.cancel': 'Close',
  'puzzle.hint': 'Hint (−25% battery)',
  'puzzle.hintShown': 'The gate number: {n}',
  'puzzle.wrong': 'Wrong! {cost}',
  'puzzle.wrong.battery': '−15% battery',
  'puzzle.wrong.heart': '−1 heart',
  'puzzle.attempts': 'Attempts left: {n}',
  'q.recall': 'Which number lit up when you passed this gate?',
  'q.add': 'Gate number + {a} = ?',
  'q.sub': 'Gate number − {a} = ?',
  'q.mul': 'Gate number × {a} = ?',
  'q.mulAdd': 'Gate number × {a} + {b} = ?',
  'q.square': '(Gate number)² − {a} = ?',
  'q.half': 'Twice the gate number + {a} = ?',
  'q.exit.last': 'Code: the number on the last gate',
  'q.exit.sum': 'Code: the sum of the {n} gate numbers on the way',
  'q.exit.firstLast': 'Code: the first gate number × the last gate number',
  'q.exit.maxMin': 'Code: the largest gate number minus the smallest',
  'q.exit.open': 'The door is open!',
  'q.shrine': 'Solve it to refill your flashlight:',
  'toast.reveal': 'Gate number: {n} — remember it!',
  'toast.battery': '+{n}% battery',
  'toast.shrine': 'The shrine refilled your flashlight!',
  'toast.shrineUsed': 'The shrine went dark',
  'toast.hurt': 'A shadow touched you! −1 heart',
  'toast.noBattery': 'The battery is empty...',
  'toast.firstGate': 'You passed a gate. To come back through it you will need that number.',
  'toast.backside': 'The gate is locked. Walk up to it and press E.',
  'toast.welcome': 'Find the exit. Aim the flashlight with the mouse.',
  'toast.exitSeen': 'You found the exit door!',
  'complete.title': 'Level complete!',
  'complete.time': 'Time: {t}',
  'complete.mistakes': 'Mistakes: {n}',
  'complete.recalled': 'Numbers recalled: {n}',
  'complete.next': 'Next level',
  'complete.retry': 'Retry',
  'complete.menu': 'Menu',
  'gameover.title': 'The light went out...',
  'gameover.body': 'You ran out of hearts. Try again!',
  'shape.square': 'Square halls',
  'shape.hex': 'Honeycomb',
  'shape.triangle': 'Triangle caves',
  'shape.polar': 'Round tower',
  'touch.light': 'Light',
  'touch.act': 'E',
};

const dicts: Record<Lang, Dict> = { uz: uz as Dict, en };

let current: Lang = 'uz';

export function setLang(lang: Lang): void {
  current = lang;
  document.documentElement.lang = lang;
}

export function getLang(): Lang {
  return current;
}

export function format(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`));
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const value = dicts[current][key];
  return format(Array.isArray(value) ? value.join('\n') : value, vars);
}

export function tList(key: MessageKey): string[] {
  const value = dicts[current][key];
  return Array.isArray(value) ? value : [value];
}

export const LANGS: { id: Lang; name: string }[] = [
  { id: 'uz', name: "O'zbekcha" },
  { id: 'en', name: 'English' },
];
