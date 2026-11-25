# Проверка фото персонажей

Дата проверки: 25.11.2026. Что проверено и как:

- Официальные арты и кадры (122 файла в `public/chars/art/`) удалены: источник и лицензия не были записаны, по виду это кадры и промо-арт студий.
- Фото с Wikimedia Commons (`public/chars/credits.json`): каждое просмотрено глазами — на всех фото люди в костюмах (косплей), иллюстраций и кадров нет.
- Лицензия, автор и страница файла взяты из данных Commons в момент загрузки (`scripts/commons_photos.py`). **Повторно онлайн не проверены**: из рабочей среды Commons недоступен. Нужна ручная сверка ссылок — колонка «Нужно».
- Обложки модераторов теперь показываются, только если указаны: фото косплея, автор, лицензия, источник. Старые обложки без этих данных скрыты.

Персонажей в каталоге: 125. С фото Commons: 102. Без фото (эмблема): 23.

| id | Персонаж | Изображение | Автор | Лицензия | Нужно |
|---|---|---|---|---|---|
| chuya | Тюя Накахара | нет, эмблема | — | — | найти свободное фото косплея |
| gojo | Сатору Годжо | нет, эмблема | — | — | найти свободное фото косплея |
| miku | Хацунэ Мику | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Hatsune_Miku_20121228.jpg) | Taichi | CC BY-SA 3.0 | сверить лицензию на странице |
| dazai | Осаму Дадзай | [фото косплея](https://commons.wikimedia.org/wiki/File:Dazai_Osamu_cosplay.jpg) | NikoBitre | CC BY-SA 4.0 | сверить лицензию на странице |
| maomao | Маомао | [фото косплея](https://commons.wikimedia.org/wiki/File:Mimi_as_Maomao_standing,_right_side_20240316a.jpg) | Solomon203 | CC BY-SA 4.0 | сверить лицензию на странице |
| shinobu | Шинобу Кочо | нет, эмблема | — | — | найти свободное фото косплея |
| nezuko | Нэдзуко Камадо | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Nezuko_Kamado_right_20200201a.jpg) | 玄史生 | CC0 | сверить лицензию на странице |
| marin | Марин Китагава | [фото косплея](https://commons.wikimedia.org/wiki/File:Megumi_Huang_as_Marin_Kitagawa_standing_on_one_leg,_front_view_20220716.jpg) | Solomon203 | CC BY-SA 4.0 | сверить лицензию на странице |
| frieren | Фрирен | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Frieren_at_Campus_Party_Nordeste_-_53999755290.jpg) | Campus Party Brasil | CC BY-SA 2.0 | сверить лицензию на странице |
| hanako | Ханако-кун | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Hanako_at_Collector%27s_Hub_Arena_Cosplay_2022.jpg) | Chongkian | CC BY-SA 4.0 | сверить лицензию на странице |
| levi | Леви Аккерман | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Levi_Ackerman_from_Attack_on_Titan_at_Yukicon_2014_-_matiast1_(20140119125021IMG_5926).jpg) | Matias Tukiainen from Espoo, Finland | CC BY 2.0 | сверить лицензию на странице |
| historia | Хистория Рейсс | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Ymir_Fritz_and_Krista_Lenz_(Historia_Reiss)_from_Attack_on_Titan_at_Otakon_2017_(36440086080).jpg) | Racillian Photos | CC BY-SA 2.0 | сверить лицензию на странице |
| makima | Макима | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Makima_from_Chainsaw_Man_at_Petit_Fancy_34_(PF34_DSC7291_14).jpg) | kxz Chen | CC BY-SA 2.0 | сверить лицензию на странице |
| yor | Йор Форджер | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Yor_Forger_at_Lalaport_ACG_Matsuri_2022.jpg) | Chongkian | CC BY-SA 4.0 | сверить лицензию на странице |
| anya | Аня Форджер | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Anya_Forger_at_Cosmania_I.jpg) | Chongkian | CC BY-SA 4.0 | сверить лицензию на странице |
| rem | Рем | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Rem,_Re-Zero_20161210b.jpg) | othree | CC BY 2.0 | сверить лицензию на странице |
| zerotwo | Зеро Ту | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Zero_Two_from_Darling_in_the_Franxx_at_FanimeCon_2018_349_(40640218840).jpg) | Michael Ocampo from United States | CC BY 2.0 | сверить лицензию на странице |
| usagi | Усаги Цукино | [фото косплея](https://commons.wikimedia.org/wiki/File:Sailor_Moon_cosplayer_at_FanimeCon_2010-05-30_3.JPG) | BrokenSphere | CC BY-SA 3.0 | сверить лицензию на странице |
| chihiro | Тихиро Огино | нет, эмблема | — | — | найти свободное фото косплея |
| tanjiro | Танджиро Камадо | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Tanjiro_Kamado_at_Collector%27s_Hub_Arena_Cosplay_2022.jpg) | Chongkian | CC BY-SA 4.0 | сверить лицензию на странице |
| zenitsu | Зеницу Агацума | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Zenitsu_Agatsuma_and_Tanjiro_Kamado_from_Demon_Slayer-_Kimetsu_no_Yaiba_at_the_2021_New_York_Comic_Con_(Batch_Edits_-_009)_(51573144261).jpg) | Romer Jed Medina from Newark, NJ, United States | CC BY-SA 2.0 | сверить лицензию на странице |
| mitsuri | Мицури Канродзи | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Mitsuri_Kanroji_at_Taiwan_Comic_Festival_20191027a.jpg) | 玄史生 | CC0 | сверить лицензию на странице |
| itadori | Юдзи Итадори | [фото косплея](https://commons.wikimedia.org/wiki/File:Y%C5%ABji_Itadori_cosplay.jpg) | Stéphane Gallay | CC BY 2.0 | сверить лицензию на странице |
| sukuna | Рёмен Сукуна | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Ryomen_Sukuna_at_Made_in_Asia_2022_(52167641228).jpg) | Miguel Discart | CC BY-SA 2.0 | сверить лицензию на странице |
| mikasa | Микаса Аккерман | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Mikasa_Ackerman,_Attack_on_Titan_at_Comic_World_Taiwan_47_20171209a.jpg) | kxz Chen | CC BY-SA 2.0 | сверить лицензию на странице |
| eren | Эрен Йегер | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Eren_Yeager.jpg) | GabboT | CC BY-SA 2.0 | сверить лицензию на странице |
| power | Пауэр | нет, эмблема | — | — | найти свободное фото косплея |
| denji | Дэндзи | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Chainsaw_Man_at_ACGHK_2022_-_D2T1701.jpg) | Jason Kwok | CC BY-SA 4.0 | сверить лицензию на странице |
| asuka | Аска Лэнгли | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayers_of_EVA_Unit_02_and_Asuka_Langley_Soryu_20121229.jpg) | Taichi | CC BY-SA 3.0 | сверить лицензию на странице |
| reiayanami | Рей Аянами | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Rei_Ayanami_at_FF30_20170729a.jpg) | kxz Chen | CC BY-SA 2.0 | сверить лицензию на странице |
| violet | Вайолет Эвергарден | [фото косплея](https://commons.wikimedia.org/wiki/File:Violet_Evergarden_cosplay_at_SMASH_2025.jpg) | Benlisquare | CC BY-SA 4.0 | сверить лицензию на странице |
| kaguya | Кагуя Синомия | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Kaguya_Shinomiya_at_FF34_20190727b.jpg) | Solomon203 | CC BY-SA 4.0 | сверить лицензию на странице |
| bocchi | Хитори Гото | [фото косплея](https://commons.wikimedia.org/wiki/File:Anime_Boston_2023_Hitori_%22Bocchi%22_Got%C5%8D_cosplay_04-08-2023_245PM.jpg) | Abzeronow | CC BY-SA 4.0 | сверить лицензию на странице |
| aihoshino | Ай Хосино | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Ai_Hoshino_from_Oshi_no_Ko_at_FanimeCon_2023_(53055821069).jpg) | LX-Designs from SF Bay Area, CA | CC BY-SA 2.0 | сверить лицензию на странице |
| todoroki | Сёто Тодороки | [фото косплея](https://commons.wikimedia.org/wiki/File:Pyrkon_2019_Cosplay_Shoto_Todoroki.jpg) | Klarqa | CC BY-SA 4.0 | сверить лицензию на странице |
| deku | Изуку Мидория | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Izuku_Midoriya_from_My_Hero_Academia_at_Japan_Impact_2023_(Japan_Impact_2023_%E2%80%93_Cosplay_groupes)_(52764997424).jpg) | Stéphane Gallay from Laconnex, Switzerland | CC BY 2.0 | сверить лицензию на странице |
| killua | Киллуа Золдик | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Killua_Zoldyck_in_2008_Taipei_International_Book_Exhibition.jpg) | Rico Shen | CC BY-SA 4.0 | сверить лицензию на странице |
| ash | Эш Кетчум | [фото косплея](https://commons.wikimedia.org/wiki/File:Tekkoshocon_2010_cosplay_142.JPG) | Piotrus (User:Piotrus) | CC BY-SA 3.0 | сверить лицензию на странице |
| kagura | Кагура | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Kagura,_Gin_Tama_in_PF22_20150509.jpg) | 玄史生 | CC0 | сверить лицензию на странице |
| gintoki | Гинтоки Саката | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Gintoki_Sakata_at_FFTC_20150801b.jpg) | 玄史生 | CC0 | сверить лицензию на странице |
| katsura | Котаро Кацура | нет, эмблема | — | — | найти свободное фото косплея |
| luffy | Монки Д. Луффи | [фото косплея](https://commons.wikimedia.org/wiki/File:Luffy_Cosplayer_with_Flag_in_CWT28_20110813.jpg) | 玄史生 | CC BY-SA 3.0 | сверить лицензию на странице |
| naruto | Наруто Узумаки | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_-_Naruto_Uzumaki_and_Sakura_Haruno.jpg) | Michael Mol from see hometown | CC BY 2.0 | сверить лицензию на странице |
| guts | Гатс | [фото косплея](https://commons.wikimedia.org/wiki/File:New_York_Comic_Con_2015_-_Guts_(21443774203).jpg) | Richie S from Brooklyn, NY, United States | CC BY 2.0 | сверить лицензию на странице |
| edward | Эдвард Элрик | [фото косплея](https://commons.wikimedia.org/wiki/File:Edward_Elric_cosplayer_at_2010_NCCBF_2010-04-18_1.JPG) | BrokenSphere | CC BY-SA 3.0 | сверить лицензию на странице |
| lawliet | Эл | [фото косплея](https://commons.wikimedia.org/wiki/File:Death_Note_Cosplayers_at_Anime_Los_Angeles_2016_Day_3.jpg) | Oliver Ayala | CC BY 2.0 | сверить лицензию на странице |
| nana | Нана Осаки | [фото косплея](https://commons.wikimedia.org/wiki/File:Jigen_%26_Nana_@Otakon2009.jpg) | Lee Burton from Lorton, VA, USA | CC BY-SA 2.0 | сверить лицензию на странице |
| vermouth | Вермут | нет, эмблема | — | — | найти свободное фото косплея |
| goku | Сон Гоку | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayers_of_Son_Goku_and_Majin_Boo,_Dragon_Ball_Z_at_Anime_Expo_20100702.jpg) | The Conmunity - Pop Culture Geek from Los Angeles, CA, USA | CC BY 2.0 | сверить лицензию на странице |
| zoro | Ророноа Зоро | [фото косплея](https://commons.wikimedia.org/wiki/File:Roronoa_Zoro_cosplayer_at_FanimeCon_2010-05-30_1.JPG) | BrokenSphere | CC BY-SA 3.0 | сверить лицензию на странице |
| nami | Нами | нет, эмблема | — | — | найти свободное фото косплея |
| itachi | Итачи Учиха | [фото косплея](https://commons.wikimedia.org/wiki/File:Itachi_%26_Deidara_cosplayers_at_FanimeCon_2010-05-30.JPG) | BrokenSphere | CC BY-SA 3.0 | сверить лицензию на странице |
| kakashi | Какаши Хатакэ | [фото косплея](https://commons.wikimedia.org/wiki/File:ANBU_Kakashi_Hatake_cosplayer_at_FanimeCon_2010-05-30_2.JPG) | BrokenSphere | CC BY-SA 3.0 | сверить лицензию на странице |
| sasuke | Саске Учиха | [фото косплея](https://commons.wikimedia.org/wiki/File:Sasuke_Uchiha_cosplayer_at_FanimeCon_2010-05-30.JPG) | BrokenSphere | CC BY-SA 3.0 | сверить лицензию на странице |
| hinata | Хината Хьюга | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Naruto_Uzumaki_and_Hinata_Hyuuga_from_The_Last-_Naruto_The_Movie_at_Animax_Carnival_Malaysia_2015,_Day_2_003_(20150329).jpg) | Farhan Ahmad Tajuddin | CC BY 2.0 | сверить лицензию на странице |
| ichigo | Ичиго Куросаки | [фото косплея](https://commons.wikimedia.org/wiki/File:Ichigo_Kurosaki_cosplayer_at_FanimeCon_2010-05-30_1.JPG) | BrokenSphere | CC BY-SA 3.0 | сверить лицензию на странице |
| lightyagami | Лайт Ягами | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Light_Yagami,_Death_Note_at_Kuantan_CosWalk_20170319.jpg) | Farhan Ahmad Tajuddin | CC BY 2.0 | сверить лицензию на странице |
| wei | Вэй Усянь | нет, эмблема | — | — | найти свободное фото косплея |
| lan | Лань Ванцзи | нет, эмблема | — | — | найти свободное фото косплея |
| xielian | Се Лянь | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_Contest_at_Copenhagen_Sakura_Festival_2026_09.jpg) | Leif Jørgensen | CC BY-SA 4.0 | сверить лицензию на странице |
| huacheng | Хуа Чэн | нет, эмблема | — | — | найти свободное фото косплея |
| harry | Гарри Поттер | [фото косплея](https://commons.wikimedia.org/wiki/File:Harry_Potter_robes.jpg) | Rmkoske | CC BY-SA 2.0 | сверить лицензию на странице |
| hermione | Гермиона Грейнджер | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Hermione_Granger_20140222.jpg) | Stefan Schubert | CC BY 2.0 | сверить лицензию на странице |
| alice | Алиса | [фото косплея](https://commons.wikimedia.org/wiki/File:Alice_in_Wonderland_Cosplay_@_HamaCon_%2714_(14452061041).jpg) | Michael Miller | CC BY 2.0 | сверить лицензию на странице |
| hatter | Безумный Шляпник | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_as_Mad_Hatter_at_j-pop-con_2014-03-29.jpg) | Slaunger | CC BY-SA 3.0 | сверить лицензию на странице |
| woland | Воланд | нет, эмблема | — | — | найти свободное фото косплея |
| margarita | Маргарита | нет, эмблема | — | — | найти свободное фото косплея |
| sherlock | Шерлок Холмс | [фото косплея](https://commons.wikimedia.org/wiki/File:SDCC13_-_Sherlock_(9345260635).jpg) | William Tung from USA | CC BY-SA 2.0 | сверить лицензию на странице |
| katniss | Китнисс Эвердин | [фото косплея](https://commons.wikimedia.org/wiki/File:WonderCon_2012_-_Katniss_from_the_Hunger_Games_(6873355224).jpg) | The Conmunity - Pop Culture Geek from Los Angeles, CA, USA | CC BY 2.0 | сверить лицензию на странице |
| percy | Перси Джексон | нет, эмблема | — | — | найти свободное фото косплея |
| kaz | Каз Бреккер | нет, эмблема | — | — | найти свободное фото косплея |
| inej | Инеж Гафа | нет, эмблема | — | — | найти свободное фото косплея |
| dracula | Граф Дракула | нет, эмблема | — | — | найти свободное фото косплея |
| littleprince | Маленький принц | нет, эмблема | — | — | найти свободное фото косплея |
| gihun | Сон Ки-хун | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Squid_Game_Guards_at_Sutera_Cosplay_Fest_2021.jpg) | Chongkian | CC BY-SA 4.0 | сверить лицензию на странице |
| wednesday | Уэнсдэй Аддамс | [фото косплея](https://commons.wikimedia.org/wiki/File:Comikaze_2014_-_Wednesday_Addams_(15708183986).jpg) | RyC - Behind The Lens from San Francisco, United States of America | CC BY 2.0 | сверить лицензию на странице |
| miles | Майлз Моралес | [фото косплея](https://commons.wikimedia.org/wiki/File:Long_Beach_Comic_Expo_2012_-_Ultimate_Spider-Man,_Miles_Morales_(7186647072).jpg) | The Conmunity - Pop Culture Geek from Los Angeles, CA, USA | CC BY 2.0 | сверить лицензию на странице |
| elsa | Эльза | [фото косплея](https://commons.wikimedia.org/wiki/File:Frozen_cosplay,_Elsa_walking_in_the_city.jpg) | Stefan Schubert | CC BY 2.0 | сверить лицензию на странице |
| neo | Нео | [фото косплея](https://commons.wikimedia.org/wiki/File:MCM_2013_-_Neo_%26_Agents_(8978331067).jpg) | Roger Murmann from Eppertshausen, Deutschland | CC BY 2.0 | сверить лицензию на странице |
| paul | Пол Атрейдес | нет, эмблема | — | — | найти свободное фото косплея |
| barbie | Барби | [фото косплея](https://commons.wikimedia.org/wiki/File:Barbie_cosplay_at_Fan_Expo_Denver_2026.jpg) | SpiritedMichelle | CC BY-SA 4.0 | сверить лицензию на странице |
| vader | Дарт Вейдер | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Darth_Vader_at_Collector%27s_Hub_2020.jpg) | Chongkian | CC BY-SA 4.0 | сверить лицензию на странице |
| jack | Джек Воробей | [фото косплея](https://commons.wikimedia.org/wiki/File:Captain_jack_sparrow_cosplay_(14233143201).jpg) | RyC - Behind The Lens from San Francisco, United States of America | CC BY 2.0 | сверить лицензию на странице |
| gandalf | Гэндальф | [фото косплея](https://commons.wikimedia.org/wiki/File:Gandalf.jpg) | Michael Neel from Knoxville, TN, USA | CC BY 2.0 | сверить лицензию на странице |
| mulan | Мулан | [фото косплея](https://commons.wikimedia.org/wiki/File:Fa_Mulan_(8270731832).jpg) | Stefan Schubert | CC BY 2.0 | сверить лицензию на странице |
| spiderman | Человек-паук | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Spider-Man_at_Brussels_Comic_Con_2019_(46385757425).jpg) | Miguel Discart | CC BY-SA 2.0 | сверить лицензию на странице |
| ironman | Железный человек | [фото косплея](https://commons.wikimedia.org/wiki/File:WonderCon_2014_-_Iron_Man_Cosplay_(13955026033).jpg) | William Tung from USA | CC BY-SA 2.0 | сверить лицензию на странице |
| loki | Локи | [фото косплея](https://commons.wikimedia.org/wiki/File:WonderCon_2015_-_Loki_cosplay_(16427144544)_(cropped).jpg) | William Tung from USA | CC BY-SA 2.0 | сверить лицензию на странице |
| wanda | Алая Ведьма | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Scarlet_Witch_at_Brussels_Comic_Con_2019_(46577218984).jpg) | Miguel Discart | CC BY-SA 2.0 | сверить лицензию на странице |
| deadpool | Дэдпул | [фото косплея](https://commons.wikimedia.org/wiki/File:C2E2_2015_-_Lady_Deadpool_cosplay_(17305965581).jpg) | GabboT | CC BY-SA 2.0 | сверить лицензию на странице |
| harley | Харли Квинн | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Harley_Quinn_at_Florida_Supercon_2013_(9358519997).jpg) | Super Festivals from Ft. Lauderdale, USA | CC BY 2.0 | сверить лицензию на странице |
| joker | Джокер | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Batman_and_Joker_at_Florida_Supercon_2013_(9358428519).jpg) | Super Festivals from Ft. Lauderdale, USA | CC BY 2.0 | сверить лицензию на странице |
| wonderwoman | Чудо-женщина | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Wonder_Woman_at_Japan_Expo_2016_(28215293281).jpg) | Miguel Discart | CC BY-SA 2.0 | сверить лицензию на странице |
| batman | Бэтмен | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Batman_at_Japan_Expo_2016_(28294913965).jpg) | Miguel Discart | CC BY-SA 2.0 | сверить лицензию на странице |
| mando | Мандалорец | [фото косплея](https://commons.wikimedia.org/wiki/File:Mandalorian_warrior_cosplay_in_Dragon_Con_Parade_2010.jpg) | Mike | CC BY 2.0 | сверить лицензию на странице |
| rey | Рей | [фото косплея](https://commons.wikimedia.org/wiki/File:Celebration_Cosplay_-_Rey_(16772273554).jpg) | Amy from United States | CC BY 2.0 | сверить лицензию на странице |
| maleficent | Малефисента | [фото косплея](https://commons.wikimedia.org/wiki/File:2014_Dragon_Con_Cosplay_-_Maleficent_(14937417038).jpg) | Amy from United States | CC BY 2.0 | сверить лицензию на странице |
| belle | Белль | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Belle_from_Beauty_and_the_Beast_at_FanimeCon_2023_(53055820329).jpg) | LX-Designs from SF Bay Area, CA | CC BY-SA 2.0 | сверить лицензию на странице |
| rapunzel | Рапунцель | [фото косплея](https://commons.wikimedia.org/wiki/File:Rapunzel_WonderCon_2018.jpg) | RightCowLeftCoast | CC BY-SA 4.0 | сверить лицензию на странице |
| eleven | Одиннадцать | нет, эмблема | — | — | найти свободное фото косплея |
| daenerys | Дейенерис Таргариен | [фото косплея](https://commons.wikimedia.org/wiki/File:Sam_Skyler_cosplay_Daenerys_Targaryen_(14236381655).jpg) | RyC - Behind The Lens from San Francisco, United States of America | CC BY 2.0 | сверить лицензию на странице |
| aang | Аанг | [фото косплея](https://commons.wikimedia.org/wiki/File:Anime_Boston_2023_Aang_Cosplay_04-08-2023_130PM.jpg) | Abzeronow | CC BY-SA 4.0 | сверить лицензию на странице |
| wanderer | Странник | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Wanderer_from_Genshin_Impact_at_Made_in_Asia_2022_(52099361333).jpg) | Miguel Discart | CC BY-SA 2.0 | сверить лицензию на странице |
| raiden | Райдэн Сёгун | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Raiden_Shogun_at_Made_in_Asia_2022_(52106490344).jpg) | Miguel Discart | CC BY-SA 2.0 | сверить лицензию на странице |
| hutao | Ху Тао | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_at_Lucca_Comics_%26_Games_2021_-_Hu_Tao.jpg) | Syrio | CC BY-SA 4.0 | сверить лицензию на странице |
| kafka | Кафка | [фото косплея](https://commons.wikimedia.org/wiki/File:Miu_as_Kafka_standing,_front_view_(53095864154).jpg) | 玄史生 | CC0 | сверить лицензию на странице |
| acheron | Ахерон | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Acheron_DSCF1300.jpg) | kxz Chen | CC BY-SA 2.0 | сверить лицензию на странице |
| ace | Эйс Трапполла | нет, эмблема | — | — | найти свободное фото косплея |
| 2b | 2B | нет, эмблема | — | — | найти свободное фото косплея |
| jinx | Джинкс | [фото косплея](https://commons.wikimedia.org/wiki/File:Jinx_at_Animate!_Columbus_2025_-_03.jpg) | John Manard for Galaxy Con | CC BY 4.0 | сверить лицензию на странице |
| link | Линк | [фото косплея](https://commons.wikimedia.org/wiki/File:RTX_2017_-_Legend_of_Zelda_cosplay_(35757004331).jpg) | Daniel Benavides from Austin, TX | CC BY 2.0 | сверить лицензию на странице |
| geralt | Геральт из Ривии | [фото косплея](https://commons.wikimedia.org/wiki/File:Montreal_Comiccon_2016_-_Geralt_of_Rivia_(28215577876).jpg) | Pikawil from Laval, Canada | CC BY-SA 2.0 | сверить лицензию на странице |
| zhongli | Чжун Ли | нет, эмблема | — | — | найти свободное фото косплея |
| venti | Венти | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Venti_at_16th_Nanjing_Comic_Dawn.jpg) | Leiem | CC BY-SA 4.0 | сверить лицензию на странице |
| furina | Фурина | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Furina,_Genshin_Impact.jpg) | 深鸣 | CC BY-SA 4.0 | сверить лицензию на странице |
| firefly | Светлячок | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Firefly_%26_Sam_F999999_key_-_54113573551.jpg) | 玄史生 | CC0 | сверить лицензию на странице |
| tifa | Тифа Локхарт | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayer_of_Tifa_Lockhart_at_FF21_20130216a.jpg) | othree | CC BY 2.0 | сверить лицензию на странице |
| cloud | Клауд Страйф | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_-_AWA14_-_Cloud_Strife.jpg) | Michael Mol | CC BY 2.0 | сверить лицензию на странице |
| dva | D.Va | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_D.Va_from_Overwatch_at_the_2016_New_York_Comic_Con_(30143129261).jpg) | Richie S from Brooklyn, NY, United States | CC BY 2.0 | сверить лицензию на странице |
| ahri | Ари | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Ahri_at_Brussels_Comic_Con_2019_(33424060098).jpg) | Miguel Discart | CC BY-SA 2.0 | сверить лицензию на странице |
| lara | Лара Крофт | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_-_AWA15_-_Lara_Croft_(3982143658).jpg) | Michael Mol from Grandville, MI | CC BY 2.0 | сверить лицензию на странице |
| ellie | Элли | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Ellie_and_Joel_from_The_Last_of_Us_at_Geek_Kon_2014_(15073595816).jpg) | Kai | CC BY 2.0 | сверить лицензию на странице |
| zelda | Принцесса Зельда | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_of_Princess_Zelda,_Anime_Expo_2010_(4836632651).jpg) | The Conmunity - Pop Culture Geek from Los Angeles, CA, USA | CC BY 2.0 | сверить лицензию на странице |
| peach | Принцесса Пич | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplay_-_AWA15_-_Princess_Peach_and_Princess_Daisy_(3982201204).jpg) | Michael Mol from Grandville, MI | CC BY 2.0 | сверить лицензию на странице |
| mario | Марио | [фото косплея](https://commons.wikimedia.org/wiki/File:Cosplayers_of_Super_Mario_Bros._20150808.jpg) | Pikawil | CC BY-SA 2.0 | сверить лицензию на странице |
