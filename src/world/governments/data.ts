/**
 * Who governs, read from Wikidata (P35, P6, P39 and P2002) on READ_ON and compared with the profiles on X. A country is
 * `ISO|name|office:person:handle;…`, whoever really runs it first; no handle where there is none or it could not be
 * confirmed. What changes later comes from `refresh` in `./live`.
 */
export const READ_ON = '2026-12-22';

export const LEADERS = `
AD|Andorra|Prime Minister:Xavier Espot Zamora:XavierEspot
AE|United Arab Emirates|President:Mohamed bin Zayed Al Nahyan:MohamedBinZayed;Prime Minister:Mohammed bin Rashid Al Maktoum:HHShkMohd
AF|Afghanistan|Prime Minister:Mohammad Hasan Akhund:
AG|Antigua and Barbuda|Prime Minister:Gaston Browne:gastonbrowne
AL|Albania|Prime Minister:Edi Rama:ediramaal;President:Bajram Begaj:
AM|Armenia|Prime Minister:Nikol Pashinyan:NikolPashinyan;President:Vahagn Khachatryan:
AO|Angola|President:João Lourenço:
AR|Argentina|President:Javier Milei:JMilei
AT|Austria|Chancellor:Christian Stocker:_CStocker;President:Alexander Van der Bellen:vanderbellen
AU|Australia|Prime Minister:Anthony Albanese:AlboMP
AZ|Azerbaijan|President:Ilham Aliyev:presidentaz;Prime Minister:Ali Asadov:
BA|Bosnia and Herzegovina|Prime Minister:Borjana Krišto:
BB|Barbados|Prime Minister:Mia Mottley:miaamormottley;President:Sandra Mason:
BD|Bangladesh|Prime Minister:Tarique Rahman:trahmanbnp
BE|Belgium|Prime Minister:Bart De Wever:Bart_DeWever;King:Philippe:
BF|Burkina Faso|President:Ibrahim Traoré:;Prime Minister:Apollinaire Joachim Kyélem de Tambèla:
BG|Bulgaria|Prime Minister:Rumen Radev:;President:Iliana Iotova:
BH|Bahrain|King:Hamad bin Isa Al Khalifa:;Prime Minister:Salman bin Hamad:
BI|Burundi|Prime Minister:Gervais Ndirakobuca:;President:Évariste Ndayishimiye:
BJ|Benin|President:Romuald Wadagni:
BN|Brunei|Sultan:Hassanal Bolkiah:
BO|Bolivia|President:Rodrigo Paz:Rodrigo_PazP
BR|Brazil|President:Luiz Inácio Lula da Silva:LulaOficial
BS|Bahamas|Prime Minister:Philip "Brave" Davis:opmthebahamas
BT|Bhutan|Prime Minister:Tshering Tobgay:tsheringtobgay;King:Jigme Khesar Namgyel Wangchuck:
BW|Botswana|President:Duma Boko:duma_boko
BY|Belarus|President:Alexander Lukashenko:;Prime Minister:Alexander Turchyn:
BZ|Belize|Prime Minister:Johnny Briceño:JohnBricenoBZE
CA|Canada|Prime Minister:Mark Carney:MarkJCarney
CD|DR Congo|President:Félix Tshisekedi:FelixUdps
CF|Central African Republic|Prime Minister:Félix Moloua:;President:Faustin-Archange Touadéra:FA_Touadera
CG|Congo|President:Denis Sassou-Nguesso:;Prime Minister:Anatole Collinet Makosso:
CI|Ivory Coast|President:Alassane Ouattara:AOuattara_PRCI;Prime Minister:Robert Beugré Mambé:
CL|Chile|President:José Antonio Kast:joseantoniokast
CM|Cameroon|President:Paul Biya:PR_Paul_BIYA;Prime Minister:Joseph Ngute:CameroonPm237
CN|China|President:Xi Jinping:;Premier:Li Qiang:
CO|Colombia|President:Abelardo de la Espriella:ABDELAESPRIELLA
CR|Costa Rica|President:Laura Fernández Delgado:
CU|Cuba|President:Miguel Díaz-Canel:DiazCanelB;Prime Minister:Manuel Marrero Cruz:MMarreroCruz
CV|Cape Verde|Prime Minister:Francisco Carvalho:;President:José Maria Neves:
CY|Cyprus|President:Nicos Christodoulides:Christodulides
CZ|Czechia|Prime Minister:Andrej Babiš:AndrejBabis;President:Petr Pavel:prezidentpavel
DE|Germany|Chancellor:Friedrich Merz:_FriedrichMerz;President:Frank-Walter Steinmeier:
DJ|Djibouti|President:Ismail Omar Guelleh:;Prime Minister:Abdoulkader Kamil Mohamed:
DK|Denmark|Prime Minister:Mette Frederiksen:;King:Frederik X:
DM|Dominica|Prime Minister:Roosevelt Skerrit:;President:Sylvanie Burton:
DO|Dominican Republic|President:Luis Abinader:luisabinader
DZ|Algeria|President:Abdelmadjid Tebboune:TebbouneAmadjid;Prime Minister:Sifi Ghrieb:
EC|Ecuador|President:Daniel Noboa:DanielNoboaOk
EE|Estonia|Prime Minister:Kristen Michal:;President:Ülle Madise:
EG|Egypt|President:Abdel Fattah el-Sisi:AlsisiOfficial;Prime Minister:Mostafa Madbouly:
ER|Eritrea|President:Isaias Afwerki:
ES|Spain|Prime Minister:Pedro Sánchez:sanchezcastejon;King:Felipe VI:
ET|Ethiopia|Prime Minister:Abiy Ahmed:AbiyAhmedAli;President:Taye Atske Selassie:
FI|Finland|Prime Minister:Petteri Orpo:PetteriOrpo;President:Alexander Stubb:alexstubb
FJ|Fiji|Prime Minister:Sitiveni Rabuka:;President:Wiliame Katonivere:
FM|Micronesia|President:Wesley Simina:
FR|France|President:Emmanuel Macron:EmmanuelMacron;Prime Minister:Sébastien Lecornu:SebLecornu
GA|Gabon|President:Brice Clotaire Oligui Nguema:;Prime Minister:Raymond Ndong Sima:
GB|United Kingdom|Prime Minister:Andy Burnham:andyburnham;King:Charles III:
GD|Grenada|Prime Minister:Dickon Mitchell:
GE|Georgia|Prime Minister:Irakli Kobakhidze:;President:Mikheil Kavelashvili:
GH|Ghana|President:John Mahama:JDMahama
GM|Gambia|President:Adama Barrow:BarrowPresident
GN|Guinea|President:Mamadi Doumbouya:;Prime Minister:Bah Oury:
GQ|Equatorial Guinea|Prime Minister:Manuel Osa Nsue Nsua:;President:Teodoro Obiang:
GR|Greece|Prime Minister:Kyriakos Mitsotakis:kmitsotakis;President:Konstantinos Tasoulas:
GT|Guatemala|President:Bernardo Arévalo de León:
GW|Guinea-Bissau|Prime Minister:Rui Duarte de Barros:
GY|Guyana|President:Irfaan Ali:DrMohamedIrfaa1
HN|Honduras|President:Nasry Asfura:
HR|Croatia|Prime Minister:Andrej Plenković:AndrejPlenkovic;President:Zoran Milanović:
HT|Haiti|Prime Minister:Alix Didier Fils-Aimé:
HU|Hungary|Prime Minister:Péter Magyar:magyarpeterMP;President:András Baka:
ID|Indonesia|President:Prabowo Subianto:prabowo
IE|Ireland|Prime Minister:Micheál Martin:MichealMartinTD;President:Catherine Connolly:
IL|Israel|Prime Minister:Gadi Eisenkot:gadi_eisenkot;President:Isaac Herzog:Isaac_Herzog
IN|India|Prime Minister:Narendra Modi:narendramodi;President:Droupadi Murmu:rashtrapatibhvn
IQ|Iraq|Prime Minister:Muhammad Shia' al-Sudani:mohamedshia;President:Nizar Amidi:
IR|Iran|President:Masoud Pezeshkian:drpezeshkian
IS|Iceland|Prime Minister:Kristrún Mjöll Frostadóttir:;President:Halla Tómasdóttir:
IT|Italy|Prime Minister:Giorgia Meloni:GiorgiaMeloni;President:Sergio Mattarella:
JM|Jamaica|Prime Minister:Andrew Holness:AndrewHolnessJM
JO|Jordan|Prime Minister:Jafar Hassan:;King:Abdullah II:KingAbdullahII
JP|Japan|Prime Minister:Sanae Takaichi:takaichi_sanae;Emperor:Naruhito:
KE|Kenya|President:William Ruto:WilliamsRuto
KG|Kyrgyzstan|Prime Minister:Adylbek Kasymaliev:;President:Sadyr Japarov:
KH|Cambodia|Prime Minister:Hun Manet:;King:Norodom Sihamoni:
KI|Kiribati|President:Taneti Maamau:
KM|Comoros|President:Azali Assoumani:
KN|Saint Kitts and Nevis|Prime Minister:Terrance Drew:
KP|North Korea|Prime Minister:Pak Thae-song:;President:Kim Jong-un:
KR|South Korea|President:Lee Jae Myung:Jaemyung_Lee;Prime Minister:Han Seong-sook:
KW|Kuwait|Emir:Mishal Al-Ahmad Al-Jaber Al-Sabah:
KZ|Kazakhstan|President:Kassym-Jomart Tokayev:TokayevKZ;Prime Minister:Olzhas Bektenov:
LA|Laos|Prime Minister:Sonexay Siphandone:;President:Thongloun Sisoulith:
LB|Lebanon|Prime Minister:Nawaf Salam:;President:Joseph Aoun:
LC|Saint Lucia|Prime Minister:Philip J. Pierre:
LI|Liechtenstein|Prime Minister:Brigitte Haas:;Prince:Hans-Adam II:
LK|Sri Lanka|President:Anura Kurankan Dissanayake:anuradisanayake;Prime Minister:Harini Amarasuriya:Dr_HariniA
LR|Liberia|President:Joseph Boakai:
LS|Lesotho|Prime Minister:Sam Matekane:;King:Letsie III:
LT|Lithuania|Prime Minister:Mindaugas Sinkevičius:;President:Gitanas Nausėda:GitanasNauseda
LU|Luxembourg|Prime Minister:Luc Frieden:LucFrieden;Grand Duke:Guillaume V:
LV|Latvia|Prime Minister:Andris Kulbergs:;President:Edgars Rinkēvičs:edgarsrinkevics
LY|Libya|Prime Minister:Abd al-Hamid Al-Dabiba:Dabaibahamid;President:Mohamed al-Menfi:
MA|Morocco|Prime Minister:Fatima Ezzahra El Mansouri:;King:Mohammed VI:
MC|Monaco|Prime Minister:Christophe Mirmand:;Prince:Albert II:
MD|Moldova|Prime Minister:Vasile Tofan:;President:Maia Sandu:sandumaiamd
ME|Montenegro|Prime Minister:Milojko Spajić:MickeySpajic;President:Jakov Milatović:JakovMilatovic
MG|Madagascar|Prime Minister:Mamitiana Rajaonarison:;President:Michael Randrianirina:
MH|Marshall Islands|President:Hilda Heine:
MK|North Macedonia|Prime Minister:Hristijan Mickoski:;President:Gordana Siljanovska-Davkova:gogamkd
ML|Mali|President:Assimi Goïta:GoitaAssimi;Prime Minister:Abdoulaye Maïga:
MM|Myanmar|Prime Minister:Min Aung Hlaing:
MN|Mongolia|Prime Minister:Uchral Nyam-Osor:;President:Khurelsukh Ukhnaa:UKhurelsukh
MR|Mauritania|President:Mohamed Ould Ghazouani:;Prime Minister:Moctar Ould Djay:
MT|Malta|Prime Minister:Robert Abela:RobertAbela_MT;President:Myriam Spiteri Debono:
MU|Mauritius|President:Dharam Gokhool:
MV|Maldives|President:Mohamed Muizzu:MMuizzu
MW|Malawi|President:Peter Mutharika:
MX|Mexico|President:Claudia Sheinbaum:Claudiashein
MY|Malaysia|Prime Minister:Anwar Ibrahim:anwaribrahim;King:Ibrahim Iskandar:
MZ|Mozambique|President:Daniel Chapo:;Prime Minister:Maria Benvinda Levy:
NA|Namibia|President:Netumbo Nandi-Ndaitwah:;Prime Minister:Elijah Ngurare:
NE|Niger|President:Abdourahamane Tiani:;Prime Minister:Ali Lamine Zeine:
NG|Nigeria|President:Bola Tinubu:officialABAT
NI|Nicaragua|President:Daniel Ortega:
NL|Netherlands|Prime Minister:Rob Jetten:RobJetten;King:William Alexander:
NO|Norway|Prime Minister:Jonas Gahr Støre:jonasgahrstore;King:Haakon VIII:
NP|Nepal|President:Ram Chandra Poudel:
NR|Nauru|President:David Adeang:
NZ|New Zealand|Prime Minister:Christopher Luxon:
OM|Oman|Sultan:Haitham bin Tarik Al Said:
PA|Panama|President:José Raúl Mulino:JoseRaulMulino
PE|Peru|President:Keiko Fujimori:KeikoFujimori
PG|Papua New Guinea|Prime Minister:James Marape:
PH|Philippines|President:Bongbong Marcos:bongbongmarcos
PK|Pakistan|Prime Minister:Shehbaz Sharif:CMShehbaz;President:Asif Ali Zardari:
PL|Poland|Prime Minister:Donald Tusk:donaldtusk;President:Karol Nawrocki:NawrockiKn
PS|Palestine|President:Mahmoud Abbas:;Prime Minister:Mohammad Mustafa:
PT|Portugal|Prime Minister:Luís Montenegro:LMontenegro_PT;President:António José Seguro:
PW|Palau|President:Surangel Whipps Jr.:Surangeljr
PY|Paraguay|President:Pedro Alliana:AllianaPedro
QA|Qatar|Emir:Tamim bin Hamad Al Thani:TamimBinHamad;Prime Minister:Mohammed bin Abdulrahman Al Thani:
RO|Romania|Prime Minister:Luca Niculescu:;President:Nicușor Dan:NicusorDanRO
RS|Serbia|Prime Minister:Đuro Macut:;President:Aleksandar Čupić:
RU|Russia|President:Vladimir Putin:;Prime Minister:Mikhail Mishustin:
RW|Rwanda|President:Paul Kagame:PaulKagame;Prime Minister:Justin Nsengiyumva:
SA|Saudi Arabia|King:King Salman:KingSalman;Prime Minister:Mohammed bin Salman:
SB|Solomon Islands|Prime Minister:Jeremiah Manele:
SC|Seychelles|President:Patrick Herminie:
SD|Sudan|President:Abdel Fattah al-Burhan:
SE|Sweden|Prime Minister:Ulf Kristersson:;King:Carl XVI Gustaf:
SG|Singapore|Prime Minister:Lawrence Wong:LawrenceWongST;President:Tharman Shanmugaratnam:Tharman_S
SI|Slovenia|Prime Minister:Janez Janša:JJansaSDS;President:Nataša Pirc Musar:nmusar
SK|Slovakia|Prime Minister:Robert Fico:RobertFicoSVK;President:Peter Pellegrini:PellegriniP_
SL|Sierra Leone|President:Julius Maada Bio:;Prime Minister:David Sengeh:dsengeh
SN|Senegal|President:Bassirou Diomaye Faye:
SO|Somalia|Prime Minister:Hamza Abdi Barre:;President:Hassan Sheikh Mohamud:
SR|Suriname|President:Jennifer Geerlings-Simons:
SS|South Sudan|President:Salva Kiir Mayardit:
ST|São Tomé and Príncipe|Prime Minister:Américo Ramos:;President:Carlos Vila Nova:
SV|El Salvador|President:Nayib Bukele:nayibbukele
SY|Syria|President:Ahmed al-Sharaa:AH_AlSharaa
SZ|Eswatini|Prime Minister:Russell Dlamini:RussellMDlamini;King:Mswati III:
TD|Chad|President:Mahamat Déby:
TG|Togo|President:Jean-Lucien Savi de Tové:;Prime Minister:Faure Essozimna Gnassingbé:FEGnassingbe
TH|Thailand|King:Rama X:
TJ|Tajikistan|President:Emomali Rahmon:;Prime Minister:Kokhir Rasulzoda:
TL|Timor-Leste|Prime Minister:Xanana Gusmão:;President:José Ramos-Horta:
TM|Turkmenistan|President:Serdar Berdimuhamedow:
TN|Tunisia|President:Kais Saied:;Prime Minister:Sarra Zaafrani:
TO|Tonga|Prime Minister:Fatafehi Fakafānua:;King:Tupou VI:
TR|Turkey|President:Recep Tayyip Erdoğan:RTErdogan
TT|Trinidad and Tobago|Prime Minister:Kamla Persad-Bissessar:;President:Christine Kangaloo:
TV|Tuvalu|Prime Minister:Ben Do:
TW|Taiwan|Prime Minister:Cho Jung-tai:;President:Lai Ching-te:ChingteLai
TZ|Tanzania|President:Samia Suluhu Hassan:
UA|Ukraine|President:Volodymyr Zelenskyy:ZelenskyyUa;Prime Minister:Serhii Koretskyi:
UG|Uganda|President:Yoweri Museveni:KagutaMuseveni;Prime Minister:Nabbanja Robinah:RobinahNabbanja
US|United States|President:Donald Trump:realDonaldTrump
UY|Uruguay|President:Yamandú Orsi:OrsiYamandu
UZ|Uzbekistan|President:Shavkat Mirziyoyev:president_uz
VA|Vatican City|Prime Minister:Raffaella Petrini:;Pope:Leo XIV:
VC|Saint Vincent and the Grenadines|Prime Minister:Godwin Friday:
VE|Venezuela|President:Delcy Rodriguez:
VN|Vietnam|President:Tô Lâm:;Prime Minister:Phạm Minh Chính:
VU|Vanuatu|President:Nikenike Vurobaravu:
WS|Samoa|President:Va'aletoa Sualauvi II:
XK|Kosovo|Prime Minister:Albin Kurti:albinkurti;President:Albulena Haxhiu:
YE|Yemen|Prime Minister:Salem Saleh bin Braik:;President:Rashad al-Alimi:PresidentRashad
ZA|South Africa|President:Cyril Ramaphosa:CyrilRamaphosa
ZM|Zambia|President:Hakainde Hichilema:HHichilema
ZW|Zimbabwe|President:Emmerson Mnangagwa:edmnangagwa
EU|European Union|President of the European Commission:Ursula von der Leyen:vonderleyen
UN|United Nations|Secretary-General:António Guterres:antonioguterres`;

/** Ministers and offices that matter to a company: `ISO|handle|name|office|person or office|what it decides about`. */
export const OFFICES = `
US|VP|JD Vance|Vice President|person|politics
US|POTUS|President of the United States|the President's official account|office|all
US|WhiteHouse|The White House|the White House|office|all
US|PressSec|White House Press Office|White House Press Secretary|office|press
US|SecRubio|Marco Rubio|Secretary of State|person|foreign
US|howardlutnick|Howard Lutnick|Secretary of Commerce|person|economy trade chips
US|CommerceGov|U.S. Department of Commerce|Department of Commerce|office|economy trade chips
US|SecScottBessent|Scott Bessent|Secretary of the Treasury|person|money tax
US|USTreasury|U.S. Treasury Department|Treasury|office|money tax
US|jamiesongreer|Jamieson Greer|United States Trade Representative|person|trade tariffs
US|mkratsios47|Michael Kratsios|Director of Science and Technology Policy|person|technology ai
US|Sonderling47|Keith Sonderling|Secretary of Labor|person|labour jobs
US|USDOL|U.S. Department of Labor|Department of Labor|office|labour jobs
US|DHSgov|U.S. Department of Homeland Security|Homeland Security|office|immigration visa
US|USCIS|U.S. Citizenship and Immigration Services|immigration service|office|immigration visa
US|SecretaryWright|Chris Wright|Secretary of Energy|person|energy power
US|StateDept|U.S. Department of State|State Department|office|foreign visa
CA|CanadianPM|Prime Minister of Canada|the Prime Minister's official account|office|all
CA|melaniejoly|Mélanie Joly|Minister of Industry|person|economy industry
CA|EvanLSolomon|Evan Solomon|Minister of Artificial Intelligence|person|technology ai
CA|FP_Champagne|François-Philippe Champagne|Minister of Finance|person|money tax
CA|ISED_CA|Innovation, Science and Economic Development Canada|ministry of industry|office|economy technology
MX|m_ebrard|Marcelo Ebrard|Secretary of Economy|person|economy trade
MX|GobiernoMX|Gobierno de México|government of Mexico|office|all
BR|geraldoalckmin|Geraldo Alckmin|Vice President|person|economy trade industry
BR|govbr|Governo do Brasil|government of Brazil|office|all
GB|10DowningStreet|UK Prime Minister|the Prime Minister's office, 10 Downing Street|office|all
GB|JohnHealey_MP|John Healey|Chancellor of the Exchequer|person|money tax
GB|leicesterliz|Liz Kendall|Technology Secretary|person|technology ai
GB|ShabanaMahmood|Shabana Mahmood|Home Secretary|person|immigration visa
GB|hmtreasury|HM Treasury|Treasury|office|money tax
FR|Elysee|Élysée|the President's office|office|all
FR|gouvernementFR|Gouvernement français|government of France|office|all
DE|bundeskanzler|Bundeskanzler Friedrich Merz|the Chancellor's official account|office|all
DE|larsklingbeil|Lars Klingbeil|Minister of Finance|person|money tax
DE|BMWE_|Bundesministerium für Wirtschaft und Energie|ministry of economy|office|economy energy trade
IT|Palazzo_Chigi|Palazzo Chigi|the Prime Minister's office|office|all
IT|Antonio_Tajani|Antonio Tajani|Foreign Minister|person|foreign trade
UA|mintsyfra|Ministry of Digital Transformation of Ukraine|digital ministry|office|technology ai
IL|IsraeliPM|Prime Minister of Israel|the Prime Minister's official account|office|all
SA|KSAmofaEN|Foreign Ministry of Saudi Arabia|foreign ministry|office|foreign
SA|MCgovSA|Ministry of Commerce of Saudi Arabia|ministry of commerce|office|economy trade
SA|aalswaha|Abdullah Alswaha|Minister of Communications and Information Technology|person|technology ai
SA|MAAljadaan|Mohammed Al-Jadaan|Minister of Finance|person|money tax
AE|OmarSAlolama|Omar Sultan Al Olama|Minister for Artificial Intelligence|person|technology ai
IN|PMOIndia|Prime Minister's Office of India|the Prime Minister's office|office|all
IN|AshwiniVaishnaw|Ashwini Vaishnaw|Minister of Electronics and Information Technology|person|technology ai chips
IN|GoI_MeitY|Ministry of Electronics and IT of India|technology ministry|office|technology ai
IN|nsitharaman|Nirmala Sitharaman|Minister of Finance|person|money tax
IN|PiyushGoyal|Piyush Goyal|Minister of Commerce|person|trade economy
JP|JPN_PMO|Prime Minister's Office of Japan|the Prime Minister's office|office|all
JP|ryosei_akazawa|Ryosei Akazawa|Minister of Economy, Trade and Industry|person|economy trade chips
JP|satsukikatayama|Satsuki Katayama|Minister of Finance|person|money tax
CN|MFA_China|Ministry of Foreign Affairs of China|foreign ministry|office|foreign trade
CN|SpokespersonCHN|Hua Chunying|Vice Minister of Foreign Affairs|person|foreign press
CN|SpoxCHN_MaoNing|Mao Ning|foreign ministry spokesperson|person|foreign press
CN|SpoxCHN_LinJian|Lin Jian|foreign ministry spokesperson|person|foreign press
JM|JISNews|Jamaica Information Service|government information service|office|press
JM|fayvalwilliams|Fayval Williams|Minister of Finance|person|money tax
NG|bosuntijani|Bosun Tijani|Minister of Communications and Digital Economy|person|technology ai
NG|NigeriaGov|Government of Nigeria|government of Nigeria|office|all
KE|StateHouseKenya|State House Kenya|the President's office|office|all
ZA|PresidencyZA|The Presidency of South Africa|the President's office|office|all
EU|EU_Commission|European Commission|European Commission|office|all
EU|HennaVirkkunen|Henna Virkkunen|Commissioner for Technological Sovereignty|person|technology ai
EU|MarosSefcovic|Maroš Šefčovič|Commissioner for Trade|person|trade tariffs
EU|kajakallas|Kaja Kallas|High Representative for Foreign Affairs|person|foreign
UN|UN|United Nations|United Nations|office|all`;
