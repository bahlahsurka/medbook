// The landing page: every approved marketing line is present word for word,
// and the interactive previews do what their copy says. Rendered with
// reduced motion (no scroll choreography), the way assistive setups see it.
// jsdom has no matchMedia/ResizeObserver; GSAP reads matchMedia when it
// loads, so these go in before the page is required. "Reduce" matches, so
// the page renders its static, reduced-motion composition.
window.matchMedia = (query) => ({
  matches: /reduce/.test(query), media: query, onchange: null,
  addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
});
global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.scrollTo = () => {};

const React = require('react');
const { act } = require('react');
const { createRoot } = require('react-dom/client');
const { ThemeProvider } = require('../lib/theme');
const LandingPage = require('../components/LandingPage').default;
const { studyMinutesToCardBudget } = require('../lib/ownCards/settings');

global.IS_REACT_ACT_ENVIRONMENT = true;

let container, root;
beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  act(() => { root.render(<ThemeProvider><LandingPage onGetStarted={() => {}} /></ThemeProvider>); });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const text = () => container.textContent.replace(/\s+/g, ' ');

// The design's new hook and marketing lines.
const NEW_LINES = [
  'Sound familiar?',
  "You've written the same thing down in so many places you've lost count.",
  'Your notebook, your notes app, a sticky note, a PDF you highlighted at 2 a.m.',
  'MedBook is where all of it goes from now on.',
  'This is what all those scattered notes become.',
  'Your medicine, in your own words',
  'Whatever you learn from a lecture, a textbook, a question bank or a ward round, you keep it here the way you understood it, with your own wording, your own highlights and your own screenshots.',
  'Organised the way your brain works',
  'Sort your notes into your own folders by organ system, name them, colour them and arrange them however makes sense to you, so you always know exactly where something lives.',
  'Paste from anywhere, formatting kept', 'Highlight in five colours', 'Pin what matters most',
  'See your notes as diagrams',
  "Turn anything you've written into a Mind Map, Knowledge Network, Clinical Flowchart, Mechanism Diagram, Comparison Map or Visual Summary that stays saved with your note.",
  'Key Points in seconds',
  'Get a short, exam-focused summary of any note with the red flags and high-yield facts marked, so revision before a test takes minutes instead of hours.',
  'Flashcards made from your own notes',
  'MedBook suggests flashcards in your own words, each one linked back to the note it came from, and you keep the ones you want with a single tap.',
  'Revision that comes back at the right time',
  "Your notes return to you for review just before you'd forget them, and each rating saves the instant you tap it, even if your connection drops.",
  'Your Anki decks come with you',
  'Bring in decks with thousands of cards, images and audio, keep their structure and tags, and study them right alongside your own notes.',
  'Study by the time you have',
  'Pick fifteen, thirty or forty-five minutes and MedBook builds a session that fits, and when a card from your notes trips you up, it takes you straight back to that note.',
  "Find anything you've saved",
  "Start typing and every note that mentions the word shows up, whichever folder it's in.",
  'Know where you stand',
  "See how long you've studied, how much of the syllabus you've covered and which subjects are starting to slip, so you always know what to open next.",
  'On your phone, tablet and laptop',
  'Install it from your browser and it opens like any other app, with dark mode and adjustable text size for long nights.',
];

// The page's existing approved copy, unchanged.
const EXISTING_LINES = [
  'Learn medicine.', 'Remember more.', 'Study better.',
  'MedBook brings your medical knowledge, notes, reviews, flashcards and AI-assisted learning into one focused workspace.',
  'See how it works', 'Built by Dr. Bahlah Surka for the way medical students actually study.',
  'A better way to learn medicine.', 'MedBook connects learning, review and memory into one study workflow.',
  'Your medical knowledge, built to stay with you.',
  'Your knowledge, connected.', 'Capture what you learn. Organize it by system. Return to it when it matters.',
  "Review Queue resurfaces what's due, automatically.",
  'Medicine is visual. MedBook remembers that.',
  'Diagrams, algorithms, flowcharts, clinical pathways and images are part of how medicine is learned. Keep them alongside your knowledge instead of leaving them scattered across screenshots, files and folders.',
  'This entry resurfaces in Review Queue like any other: the diagram comes back with it, not as a separate file to go dig up.',
  'Two real ways this becomes active recall, not just something you looked at once.',
  'Anatomy, pathways, pharmacology, pathology: whatever the source, it stays with the knowledge it belongs to.',
  "Some things shouldn't just be looked at. They should be remembered.",
  'When you need another layer of understanding.',
  "MedBook's AI Analysis reads your own Review Notes and organizes them into Key Learning Points, High Yield facts, Clinical Pearls and more, another way to look at material you've already written.",
  "It only reorganizes what you've already written. Your notes, and your judgment, stay yours.",
  'Built by a doctor.', 'Dr. Bahlah Surka', 'An app for medical students, made by a doctor.',
  'Medical study is demanding, fragmented, and deeply personal: dense material spread across notes, slides, images, and flashcards that rarely talk to each other. MedBook was built by a doctor who wanted one place to actually learn and retain it, not just store it.',
  'Use MedBook wherever you study.', 'MedBook installs straight from your browser, no app store required.',
  'Your next study session starts here.',
  'Bring your notes, images, and flashcards into one place built for how you actually study.',
  'A connected place for medical notes, review, flashcards, and the images that go with them.',
];

test.each(NEW_LINES)('new line present verbatim: %s', (line) => {
  expect(text()).toContain(line);
});

test.each(EXISTING_LINES)('existing line unchanged: %s', (line) => {
  expect(text()).toContain(line);
});

test('the story runs in order: hero → problem → library → features → existing chapters', () => {
  const ids = Array.from(container.querySelectorAll('main > section')).map(s => s.id).filter(Boolean);
  const order = ['mb-land-problem', 'mb-land-features', 'mb-land-narrative', 'mb-land-knowledge', 'mb-land-visual', 'mb-land-ai', 'mb-land-creator', 'mb-land-install'];
  const positions = order.map(id => ids.indexOf(id));
  expect(positions.every(p => p >= 0)).toBe(true);
  expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  expect(container.querySelector('h1').textContent).toBe('Learn medicine.Remember more.Study better.');
});

const button = (label) => Array.from(container.querySelectorAll('button')).find(b => b.textContent.trim() === label);

test('Study by time uses the app\'s own planning rate', () => {
  const tile = container.querySelector('.mb-b-time');
  expect(tile.textContent).toContain(`≈ ${studyMinutesToCardBudget(30)} cards`);
  act(() => { Array.from(tile.querySelectorAll('button')).find(b => b.textContent === '45 min').click(); });
  expect(tile.textContent).toContain(`≈ ${studyMinutesToCardBudget(45)} cards`);
});

test('search filters notes across folders as you type', () => {
  const tile = container.querySelector('.mb-b-search');
  const titles = () => Array.from(tile.querySelectorAll('li')).map(li => li.querySelector('span')?.textContent || li.textContent);
  expect(titles()).toEqual(['Hyponatremia: SIADH', 'Thiazide diuretics: side effects', 'SSRIs: adverse effects']);
  const input = tile.querySelector('input');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  act(() => { setter.call(input, 'digoxin'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(titles()).toEqual(['Digoxin toxicity: ECG changes']);
  act(() => { setter.call(input, 'zzz'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(tile.textContent).toContain('No notes mention that yet.');
});

test('the flashcard flips, and a rating shows it saved', () => {
  const card = container.querySelector('.mb-flash');
  expect(card.getAttribute('aria-pressed')).toBe('false');
  act(() => { card.click(); });
  expect(card.getAttribute('aria-pressed')).toBe('true');
  act(() => { button('Good3d').click(); });
  expect(container.querySelector('.mb-b-revision').textContent).toContain('Saved');
});

test('the diagram type chips switch the diagram', () => {
  const chip = button('Comparison Map');
  expect(chip.getAttribute('aria-pressed')).toBe('false');
  act(() => { chip.click(); });
  expect(chip.getAttribute('aria-pressed')).toBe('true');
  expect(button('Mind Map').getAttribute('aria-pressed')).toBe('false');
});

test('feature chips and capability pills are real, toggleable buttons', () => {
  const pin = button('Pin what matters most');
  act(() => { pin.click(); });
  expect(pin.getAttribute('aria-pressed')).toBe('true');
  const systems = button('Systems');
  act(() => { systems.click(); });
  expect(systems.getAttribute('aria-pressed')).toBe('true');
});
