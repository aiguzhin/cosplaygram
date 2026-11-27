// Названия персонажей и произведений на разных языках.
// Русские названия хранятся в themes.js. Здесь — официальные международные (английские) названия
// и другие известные написания для поиска: оригинал латиницей, японское/китайское написание, сокращения.
// Правило: не придумываем переводы. Если подтверждённого названия на языке нет — показываем международное.
// Казахский интерфейс показывает международные названия (проверенного казахского перевода у этих произведений нет).
//
// Формат: id: [имя по-английски, произведение по-английски, [другие написания для поиска]]
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CGNames = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const N = {
    classic: ['Cosplaygram Classic', 'Gold thread on a dark stage', []],
    'classic-light': ['Cosplaygram Classic, light', 'A workshop in daylight', []],
    chuya: ['Chuuya Nakahara', 'Bungo Stray Dogs', ['Chuya', 'Nakahara Chuuya', '中原中也', 'Чуя']],
    gojo: ['Satoru Gojo', 'Jujutsu Kaisen', ['Gojo Satoru', 'Gojou', '五条悟', 'Годзё']],
    miku: ['Hatsune Miku', 'Vocaloid', ['Miku', '初音ミク', 'Мику Хацунэ']],
    dazai: ['Osamu Dazai', 'Bungo Stray Dogs', ['Dazai Osamu', '太宰治', 'Дазай']],
    maomao: ['Maomao', 'The Apothecary Diaries', ['Kusuriya no Hitorigoto', '猫猫', 'Мао Мао']],
    shinobu: ['Shinobu Kocho', 'Demon Slayer', ['Kochou Shinobu', 'Kimetsu no Yaiba', '胡蝶しのぶ', 'Шинобу Кочоу']],
    nezuko: ['Nezuko Kamado', 'Demon Slayer', ['Kamado Nezuko', 'Kimetsu no Yaiba', '竈門禰豆子', 'Незуко']],
    marin: ['Marin Kitagawa', 'My Dress-Up Darling', ['Kitagawa Marin', 'Sono Bisque Doll', '喜多川海夢']],
    frieren: ['Frieren', 'Frieren: Beyond Journey\'s End', ['Sousou no Frieren', 'フリーレン']],
    hanako: ['Hanako-kun', 'Toilet-Bound Hanako-kun', ['Jibaku Shounen Hanako-kun', 'Ханако']],
    levi: ['Levi Ackerman', 'Attack on Titan', ['Levi', 'Rivaille', 'Shingeki no Kyojin', 'リヴァイ', 'Ривай']],
    historia: ['Historia Reiss', 'Attack on Titan', ['Krista Lenz', 'Christa', 'Shingeki no Kyojin', 'Криста']],
    makima: ['Makima', 'Chainsaw Man', ['マキマ']],
    yor: ['Yor Forger', 'Spy × Family', ['Spy x Family', 'Yor Briar', 'ヨル・フォージャー']],
    anya: ['Anya Forger', 'Spy × Family', ['Spy x Family', 'アーニャ']],
    rem: ['Rem', 'Re:Zero − Starting Life in Another World', ['Re Zero', 'レム']],
    zerotwo: ['Zero Two', 'Darling in the Franxx', ['002', 'Code 002', 'ゼロツー', 'Зиро Ту']],
    usagi: ['Usagi Tsukino', 'Sailor Moon', ['Sailor Moon', 'Bunny', '月野うさぎ', 'Банни']],
    chihiro: ['Chihiro Ogino', 'Spirited Away', ['Sen', 'Sen to Chihiro', '荻野千尋', 'Сэн']],
    tanjiro: ['Tanjiro Kamado', 'Demon Slayer', ['Kamado Tanjirou', 'Kimetsu no Yaiba', '竈門炭治郎', 'Тандзиро']],
    zenitsu: ['Zenitsu Agatsuma', 'Demon Slayer', ['Agatsuma Zenitsu', 'Kimetsu no Yaiba', '我妻善逸', 'Дзэнъицу']],
    mitsuri: ['Mitsuri Kanroji', 'Demon Slayer', ['Kanroji Mitsuri', 'Kimetsu no Yaiba', '甘露寺蜜璃', 'Мицури Канроджи']],
    itadori: ['Yuji Itadori', 'Jujutsu Kaisen', ['Itadori Yuuji', '虎杖悠仁', 'Юджи']],
    sukuna: ['Ryomen Sukuna', 'Jujutsu Kaisen', ['Sukuna', '両面宿儺']],
    mikasa: ['Mikasa Ackerman', 'Attack on Titan', ['Mikasa', 'Shingeki no Kyojin', 'ミカサ']],
    eren: ['Eren Yeager', 'Attack on Titan', ['Eren Jaeger', 'Shingeki no Kyojin', 'エレン', 'Эрен Егер']],
    power: ['Power', 'Chainsaw Man', ['パワー']],
    denji: ['Denji', 'Chainsaw Man', ['デンジ', 'Денджи']],
    asuka: ['Asuka Langley Soryu', 'Neon Genesis Evangelion', ['Asuka', 'Evangelion', 'Eva', 'アスカ']],
    reiayanami: ['Rei Ayanami', 'Neon Genesis Evangelion', ['Ayanami Rei', 'Evangelion', 'Eva', '綾波レイ']],
    violet: ['Violet Evergarden', 'Violet Evergarden', ['ヴァイオレット']],
    kaguya: ['Kaguya Shinomiya', 'Kaguya-sama: Love Is War', ['Shinomiya Kaguya', '四宮かぐや', 'Кагуя Шиномия']],
    bocchi: ['Hitori Gotoh', 'Bocchi the Rock!', ['Bocchi', 'Hitori Goto', '後藤ひとり', 'Бочча', 'Бокки']],
    aihoshino: ['Ai Hoshino', 'Oshi no Ko', ['Hoshino Ai', '【推しの子】', '星野アイ']],
    todoroki: ['Shoto Todoroki', 'My Hero Academia', ['Todoroki Shouto', 'Boku no Hero Academia', '轟焦凍', 'Шото']],
    deku: ['Izuku Midoriya', 'My Hero Academia', ['Deku', 'Midoriya Izuku', 'Boku no Hero Academia', '緑谷出久', 'Деку']],
    killua: ['Killua Zoldyck', 'Hunter × Hunter', ['Hunter x Hunter', 'キルア', 'Киллуа Цолдик']],
    ash: ['Ash Ketchum', 'Pokémon', ['Satoshi', 'Pokemon', 'サトシ', 'Эш']],
    kagura: ['Kagura', 'Gintama', ['神楽']],
    gintoki: ['Gintoki Sakata', 'Gintama', ['Sakata Gintoki', 'Gin-san', '坂田銀時']],
    katsura: ['Kotaro Katsura', 'Gintama', ['Katsura', 'Zura', '桂小太郎']],
    luffy: ['Monkey D. Luffy', 'One Piece', ['Luffy', 'Monkey D Luffy', 'ルフィ', 'Луффи']],
    naruto: ['Naruto Uzumaki', 'Naruto', ['Uzumaki Naruto', 'うずまきナルト']],
    guts: ['Guts', 'Berserk', ['Gatsu', 'ガッツ', 'Гатц']],
    edward: ['Edward Elric', 'Fullmetal Alchemist', ['Ed Elric', 'Hagane no Renkinjutsushi', 'エドワード', 'Эд']],
    lawliet: ['L', 'Death Note', ['L Lawliet', 'Lawliet', 'Ryuzaki', 'エル', 'Рюдзаки']],
    nana: ['Nana Osaki', 'Nana', ['Osaki Nana', '大崎ナナ']],
    vermouth: ['Vermouth', 'Detective Conan', ['Case Closed', 'Sharon Vineyard', 'ベルモット']],
    goku: ['Son Goku', 'Dragon Ball', ['Goku', 'Kakarot', '孫悟空', 'Гоку']],
    zoro: ['Roronoa Zoro', 'One Piece', ['Zoro', 'ゾロ', 'Зоро']],
    nami: ['Nami', 'One Piece', ['ナミ']],
    itachi: ['Itachi Uchiha', 'Naruto', ['Uchiha Itachi', 'うちはイタチ']],
    kakashi: ['Kakashi Hatake', 'Naruto', ['Hatake Kakashi', 'はたけカカシ']],
    sasuke: ['Sasuke Uchiha', 'Naruto', ['Uchiha Sasuke', 'うちはサスケ']],
    hinata: ['Hinata Hyuga', 'Naruto', ['Hyuuga Hinata', '日向ヒナタ']],
    ichigo: ['Ichigo Kurosaki', 'Bleach', ['Kurosaki Ichigo', '黒崎一護']],
    lightyagami: ['Light Yagami', 'Death Note', ['Yagami Light', 'Kira', '夜神月', 'Кира']],
    wei: ['Wei Wuxian', 'Grandmaster of Demonic Cultivation', ['Mo Dao Zu Shi', 'The Untamed', 'Wei Ying', '魏无羡']],
    lan: ['Lan Wangji', 'Grandmaster of Demonic Cultivation', ['Mo Dao Zu Shi', 'The Untamed', 'Lan Zhan', '蓝忘机']],
    xielian: ['Xie Lian', 'Heaven Official\'s Blessing', ['Tian Guan Ci Fu', 'TGCF', '谢怜']],
    huacheng: ['Hua Cheng', 'Heaven Official\'s Blessing', ['Tian Guan Ci Fu', 'TGCF', 'San Lang', '花城']],
    harry: ['Harry Potter', 'Harry Potter', []],
    hermione: ['Hermione Granger', 'Harry Potter', []],
    alice: ['Alice', 'Alice\'s Adventures in Wonderland', ['Alice in Wonderland']],
    hatter: ['The Mad Hatter', 'Alice\'s Adventures in Wonderland', ['Hatter', 'Mad Hatter', 'Alice in Wonderland']],
    woland: ['Woland', 'The Master and Margarita', ['Воланд']],
    margarita: ['Margarita', 'The Master and Margarita', []],
    sherlock: ['Sherlock Holmes', 'The Adventures of Sherlock Holmes', ['Sherlock']],
    katniss: ['Katniss Everdeen', 'The Hunger Games', ['Китнис']],
    percy: ['Percy Jackson', 'Percy Jackson & the Olympians', ['Percy Jackson and the Olympians']],
    kaz: ['Kaz Brekker', 'Six of Crows', []],
    inej: ['Inej Ghafa', 'Six of Crows', []],
    dracula: ['Count Dracula', 'Dracula', ['Dracula']],
    littleprince: ['The Little Prince', 'The Little Prince', ['Le Petit Prince']],
    gihun: ['Seong Gi-hun', 'Squid Game', ['Gi-hun', 'Player 456', '성기훈', 'Сон Ги Хун']],
    wednesday: ['Wednesday Addams', 'Wednesday', ['Уэнздей', 'Венсдей']],
    miles: ['Miles Morales', 'Spider-Man: Across the Spider-Verse', ['Spider-Verse', 'Spider-Man: Into the Spider-Verse']],
    elsa: ['Elsa', 'Frozen', []],
    neo: ['Neo', 'The Matrix', ['Thomas Anderson', 'Matrix']],
    paul: ['Paul Atreides', 'Dune', ['Muad\'Dib']],
    barbie: ['Barbie', 'Barbie', []],
    vader: ['Darth Vader', 'Star Wars', ['Vader', 'Anakin Skywalker', 'Энакин']],
    jack: ['Jack Sparrow', 'Pirates of the Caribbean', ['Captain Jack Sparrow', 'Джек Спэрроу']],
    gandalf: ['Gandalf', 'The Lord of the Rings', ['LOTR', 'Гендальф']],
    mulan: ['Mulan', 'Mulan', ['Hua Mulan']],
    spiderman: ['Spider-Man', 'Marvel', ['Spiderman', 'Peter Parker', 'Питер Паркер']],
    ironman: ['Iron Man', 'Marvel', ['Tony Stark', 'Тони Старк']],
    loki: ['Loki', 'Marvel', []],
    wanda: ['Scarlet Witch', 'Marvel', ['Wanda Maximoff', 'Ванда Максимофф']],
    deadpool: ['Deadpool', 'Marvel', ['Wade Wilson']],
    harley: ['Harley Quinn', 'DC', ['Харли Квин']],
    joker: ['Joker', 'DC', ['The Joker']],
    wonderwoman: ['Wonder Woman', 'DC', ['Diana Prince']],
    batman: ['Batman', 'DC', ['Bruce Wayne', 'Брюс Уэйн']],
    mando: ['The Mandalorian', 'Star Wars', ['Mandalorian', 'Din Djarin', 'Mando']],
    rey: ['Rey', 'Star Wars', ['Rey Skywalker']],
    maleficent: ['Maleficent', 'Maleficent', []],
    belle: ['Belle', 'Beauty and the Beast', []],
    rapunzel: ['Rapunzel', 'Tangled', ['Рапунцель: Запутанная история']],
    eleven: ['Eleven', 'Stranger Things', ['El', '011', 'Оди']],
    daenerys: ['Daenerys Targaryen', 'Game of Thrones', ['Khaleesi', 'Дейнерис', 'Кхалиси']],
    aang: ['Aang', 'Avatar: The Last Airbender', ['Avatar Aang']],
    wanderer: ['Wanderer', 'Genshin Impact', ['Scaramouche', 'Kunikuzushi', 'Скарамучча', 'Скарамуш']],
    raiden: ['Raiden Shogun', 'Genshin Impact', ['Ei', 'Baal', 'Raiden Ei', 'Райдэн Эи', 'Райден']],
    hutao: ['Hu Tao', 'Genshin Impact', ['胡桃']],
    kafka: ['Kafka', 'Honkai: Star Rail', ['HSR']],
    acheron: ['Acheron', 'Honkai: Star Rail', ['HSR', 'Raiden Mei']],
    ace: ['Ace Trappola', 'Disney Twisted-Wonderland', ['Twisted Wonderland', 'Эйс']],
    '2b': ['2B', 'NieR:Automata', ['YoRHa No.2 Type B', 'Nier Automata']],
    jinx: ['Jinx', 'Arcane / League of Legends', ['Arcane', 'League of Legends', 'LoL', 'Powder']],
    link: ['Link', 'The Legend of Zelda', ['Zelda']],
    geralt: ['Geralt of Rivia', 'The Witcher', ['Geralt', 'Witcher', 'Wiedźmin']],
    zhongli: ['Zhongli', 'Genshin Impact', ['Morax', 'Чжунли']],
    venti: ['Venti', 'Genshin Impact', ['Barbatos']],
    furina: ['Furina', 'Genshin Impact', ['Focalors']],
    firefly: ['Firefly', 'Honkai: Star Rail', ['HSR', 'SAM']],
    tifa: ['Tifa Lockhart', 'Final Fantasy VII', ['FF7', 'FFVII']],
    cloud: ['Cloud Strife', 'Final Fantasy VII', ['FF7', 'FFVII']],
    dva: ['D.Va', 'Overwatch', ['Dva', 'Hana Song']],
    ahri: ['Ahri', 'League of Legends', ['LoL']],
    lara: ['Lara Croft', 'Tomb Raider', []],
    ellie: ['Ellie', 'The Last of Us', ['Ellie Williams', 'TLOU']],
    zelda: ['Princess Zelda', 'The Legend of Zelda', ['Zelda']],
    peach: ['Princess Peach', 'Super Mario', ['Peach', 'Mario']],
    mario: ['Mario', 'Super Mario', ['Super Mario Bros.']],
  };

  // Русские названия произведений, которые в themes.js записаны по-русски, и их известные варианты
  const WORK_ALIASES_RU = {
    'Демон-убийца': 'Demon Slayer', 'Клинок': 'Demon Slayer', 'Атака на титанов': 'Attack on Titan',
    'Евангелион': 'Neon Genesis Evangelion', 'Драконий жемчуг': 'Dragon Ball', 'Ван Пис': 'One Piece',
  };

  const get = (id) => N[id] || null;
  // имя персонажа на языке интерфейса: ru — из themes.js, en/kk и прочие — международное
  function name(theme, lang) {
    if (!theme || lang === 'ru') return theme?.name || '';
    const n = N[theme.id];
    return n ? n[0] : theme.name;
  }
  function work(theme, lang) {
    if (!theme || lang === 'ru') return theme?.from || '';
    const n = N[theme.id];
    return n ? n[1] : theme.from;
  }
  // все строки, по которым персонажа можно найти: русские, международные, варианты написания
  function searchTerms(theme) {
    const n = N[theme.id];
    const out = [theme.name, theme.from];
    if (n) out.push(n[0], n[1], ...n[2]);
    for (const [ru, en] of Object.entries(WORK_ALIASES_RU)) if (n && n[1] === en) out.push(ru);
    return out.filter(Boolean);
  }

  return { NAMES: N, get, name, work, searchTerms };
});
