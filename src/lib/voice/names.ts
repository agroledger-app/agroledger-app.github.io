/** Common Uzbek first names (written the way `norm` writes them), to tell people from things and women from men. */
const F =
  "salima malika dilnoza nargiza nodira gulnora gulnoza zulfiya zulayxo zebo zebuniso ziyoda zarina zamira zuhra fotima oysha oyshaxon barno bahora mohira mohinur munira muhayyo muazzam mavluda matluba maftuna madina muqaddas mastura marhabo mahliyo mushtariy muxlisa kamola karima komila laylo lobar lola latofat umida ugiloy o'g'iloy oydin oygul oybarchin ozoda odina ra'no rano rayhon robiya ruxshona roziya rahima saodat sabohat sabrina sadoqat sanobar saida sayyora sevara sevinch shahlo shahnoza shoira shohista shoxista sitora surayyo tamara tursunoy tojixon xadicha xosiyat hosiyat hilola hulkar iroda inobat intizor yulduz yoqut feruza farida fazilat farangiz firuza aziza adolat anora asal asila aida dildora dilbar dilafruz dilfuza dilrabo dilorom durdona gavhar guli gulchehra gulbahor gulsanam guljahon gulshan gulsara gulruh nigora nilufar nafisa nozima noila naima nasiba nazokat nazira nigina parizoda parvina charos chinora jamila risolat rohila soliha soxiba sohiba tabassum tohira vasila vazira zilola zuhro e'zoza ezoza enajon xurshida hurshida shaxnoza sarvinoz sumayya sadbarg hafiza habiba halima hamida"
const M =
  "akmal karim olim salim jasur sardor sherzod rustam ravshan rahim rasul ulug'bek ulugbek umid umar usmon otabek odil oybek ozod orif olimjon alisher aziz azamat anvar abdulla abdulaziz abror abdurahmon ahmad ahror akbar akrom ali alijon asad asror avaz aybek bahodir baxtiyor bahrom bobur botir bekzod behruz begzod davron diyor dilshod doniyor donyor dilmurod elyor eldor erkin eshmat toshmat farrux farhod fayzulla feruz furqat g'ayrat gayrat g'ani gani hamid hasan husan hakim hamza xasan xusan xurshid hurshid ibrohim ilhom ikrom islom ismoil ilyos isroil jahongir jamshid javohir javlon jo'ra jora jalol jamol kamol kamoliddin kozim komil laziz lochin ma'ruf maruf mansur mirzo mirjalol muhammad muhammadjon muxammad murod murodjon mustafo muzaffar muslim nodir nodirbek nurbek nurali nuriddin ne'mat nemat nosir normat oqil po'lat polat qodir qobil qahramon quvonch ramazon ro'zi rozi saidjon said samandar sanjar sarvar shavkat shuhrat shokir shoxrux shohruh shamsiddin sirojiddin sobir sodiq sunnat suhrob tohir temur timur to'lqin tolqin tolib toxir ulmas o'lmas o'tkir otkir valijon vali vohid xamid xolmat yusuf yo'ldosh yoldosh yahyo zafar zohid ziyod zokir zayniddin musa muso iso bilol amir amirbek oybek o'rol"
const clean = (s: string) => s.split(/\s+/)
export const FEMALE = new Set(clean(F))
export const MALE = new Set(clean(M))

/** Ends often stuck to a name as a kind form: Akmaljon, Salimaxon, Karimboy. */
const FORM = /(jonim|jon|xon|bonu|boy|bek|oy|gul)$/

export function isName(w: string) {
  return FEMALE.has(w) || MALE.has(w) || (FORM.test(w) && (FEMALE.has(w.replace(FORM, '')) || MALE.has(w.replace(FORM, ''))))
}

/** Woman or man, from the name. `sure` is false when it is only a guess from how the name ends. */
export function genderOf(name: string): { gender: 'male' | 'female' | ''; sure: boolean } {
  const words = name.split(/\s+/)
  // a surname says it plainly: Karimova / Karimov
  if (words.some((w) => w.length > 5 && /(ova|eva|yeva|qizi)$/.test(w))) return { gender: 'female', sure: true }
  if (words.some((w) => w.length > 5 && /(ov|ev|yev|o'g'li)$/.test(w))) return { gender: 'male', sure: true }
  const w = words[0] ?? ''
  const base = w.replace(FORM, '')
  if (FEMALE.has(w)) return { gender: 'female', sure: true }
  if (MALE.has(w)) return { gender: 'male', sure: true }
  if (FEMALE.has(base)) return { gender: 'female', sure: true }
  if (/(oy|gul|bonu|niso|noza|xon)$/.test(w) && w.length > 4) return { gender: 'female', sure: !/xon$/.test(w) }
  if (MALE.has(base)) return { gender: 'male', sure: true }
  if (/(bek|boy|iddin|ulla|mirza|murod|berdi|qul)$/.test(w)) return { gender: 'male', sure: true }
  if (w.length > 3 && /a$/.test(w)) return { gender: 'female', sure: false }
  return { gender: w ? 'male' : '', sure: false }
}
