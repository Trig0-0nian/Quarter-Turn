import { usePrefs } from './prefs';
import type { Prefs } from '../core/schema';

export type Tongue = Prefs['tongue'];
type Line = 'rock' | 'gap' | 'left' | 'right' | 'stop' | 'still' | 'quiet';

export const TONGUES: readonly { id: Tongue; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'pt', label: 'Português' },
  { id: 'it', label: 'Italiano' },
  { id: 'bn', label: 'বাংলা' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'ja', label: '日本語' },
];

/** {n} is a number, {leg} a letter. */
export const LINES: Record<Tongue, Record<Line, string>> = {
  en: {
    rock: 'Rock the table. Press one corner, then the opposite one.',
    gap: '{n} millimetres under leg {leg}.',
    left: 'Turn the table {n} degrees anticlockwise.',
    right: 'Turn the table {n} degrees clockwise.',
    stop: 'Stop.',
    still: 'The table stands still.',
    quiet: 'I felt no rocking. Is it still?',
  },
  es: {
    rock: 'Balancea la mesa. Presiona una esquina y luego la opuesta.',
    gap: '{n} milímetros bajo la pata {leg}.',
    left: 'Gira la mesa {n} grados en sentido antihorario.',
    right: 'Gira la mesa {n} grados en sentido horario.',
    stop: 'Para.',
    still: 'La mesa ya no cojea.',
    quiet: 'No he notado ningún balanceo. ¿Está firme?',
  },
  fr: {
    rock: 'Faites basculer la table. Appuyez sur un coin, puis sur le coin opposé.',
    gap: '{n} millimètres sous le pied {leg}.',
    left: 'Tournez la table de {n} degrés dans le sens inverse des aiguilles d’une montre.',
    right: 'Tournez la table de {n} degrés dans le sens des aiguilles d’une montre.',
    stop: 'Stop.',
    still: 'La table est stable.',
    quiet: 'Je n’ai senti aucun mouvement. Est-elle stable ?',
  },
  de: {
    rock: 'Bring den Tisch zum Wackeln. Drück auf eine Ecke, dann auf die gegenüberliegende.',
    gap: '{n} Millimeter unter Bein {leg}.',
    left: 'Dreh den Tisch {n} Grad gegen den Uhrzeigersinn.',
    right: 'Dreh den Tisch {n} Grad im Uhrzeigersinn.',
    stop: 'Stopp.',
    still: 'Der Tisch steht fest.',
    quiet: 'Ich habe kein Wackeln gespürt. Steht er fest?',
  },
  pt: {
    rock: 'Balance a mesa. Pressione um canto e depois o canto oposto.',
    gap: '{n} milímetros sob a perna {leg}.',
    left: 'Gire a mesa {n} graus no sentido anti-horário.',
    right: 'Gire a mesa {n} graus no sentido horário.',
    stop: 'Pare.',
    still: 'A mesa está firme.',
    quiet: 'Não senti nenhum balanço. Ela está firme?',
  },
  it: {
    rock: 'Fai dondolare il tavolo. Premi un angolo, poi quello opposto.',
    gap: '{n} millimetri sotto la gamba {leg}.',
    left: 'Gira il tavolo di {n} gradi in senso antiorario.',
    right: 'Gira il tavolo di {n} gradi in senso orario.',
    stop: 'Fermo.',
    still: 'Il tavolo è stabile.',
    quiet: 'Non ho sentito alcun movimento. È stabile?',
  },
  bn: {
    rock: 'টেবিলটা দোলান। এক কোণে চাপ দিন, তারপর বিপরীত কোণে।',
    gap: '{leg} পায়ার নিচে {n} মিলিমিটার ফাঁক।',
    left: 'টেবিলটা ঘড়ির কাঁটার উল্টো দিকে {n} ডিগ্রি ঘোরান।',
    right: 'টেবিলটা ঘড়ির কাঁটার দিকে {n} ডিগ্রি ঘোরান।',
    stop: 'থামুন।',
    still: 'টেবিলটা এখন আর নড়ছে না।',
    quiet: 'কোনো দোলা টের পাইনি। টেবিলটা কি স্থির?',
  },
  hi: {
    rock: 'मेज़ को हिलाइए। एक कोना दबाइए, फिर सामने वाला कोना।',
    gap: 'पाए {leg} के नीचे {n} मिलीमीटर की जगह है।',
    left: 'मेज़ को घड़ी की उल्टी दिशा में {n} डिग्री घुमाइए।',
    right: 'मेज़ को घड़ी की दिशा में {n} डिग्री घुमाइए।',
    stop: 'रुकिए।',
    still: 'मेज़ अब नहीं हिलती।',
    quiet: 'मुझे कोई हलचल महसूस नहीं हुई। क्या मेज़ स्थिर है?',
  },
  ja: {
    rock: 'テーブルを揺らしてください。ひとつの角を押し、次に反対の角を押します。',
    gap: '脚{leg}の下に{n}ミリのすき間があります。',
    left: 'テーブルを反時計回りに{n}度回してください。',
    right: 'テーブルを時計回りに{n}度回してください。',
    stop: '止めてください。',
    still: 'テーブルは安定しました。',
    quiet: '揺れを感じませんでした。安定していますか。',
  },
};

export const fill = (t: Tongue, line: Line, n?: number | string, leg?: string): string => LINES[t][line].replace('{n}', String(n ?? '')).replace('{leg}', leg ?? '');

export const canSpeak = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** True when this device has a voice for the language. Lists arrive late on some phones, so an empty list counts as yes. */
export function hasVoice(t: Tongue): boolean {
  if (!canSpeak()) return false;
  const v = window.speechSynthesis.getVoices();
  return !v.length || v.some((x) => x.lang.toLowerCase().startsWith(t));
}

/** Say a line in the chosen language, cutting off whatever was being said. Returns the words for the screen. */
export function tellAloud(line: Line, n?: number | string, leg?: string): string {
  const { speak, tongue } = usePrefs.getState();
  const words = fill(tongue, line, n, leg);
  if (speak && canSpeak()) {
    const u = new SpeechSynthesisUtterance(words);
    u.lang = tongue;
    u.rate = 1.02;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }
  return words;
}
export const hush = (): void => {
  if (canSpeak()) window.speechSynthesis.cancel();
};
