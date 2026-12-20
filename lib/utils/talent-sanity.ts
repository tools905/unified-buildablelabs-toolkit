// Catches answers on the application form that are plainly not real: keyboard mashing, "test",
// "asdf", the same character over and over, 9999999999, test@test.com, the example text copied
// back. Deliberately loose: it only flags what is obviously junk, never a real but unusual answer.

const JUNK_WORDS = new Set([
  "test", "testing", "tester", "abc", "abcd", "abcde", "xyz", "asdf", "asdfg", "asdfgh", "qwerty", "qwert", "zxcv", "zxcvb",
  "sample", "dummy", "fake", "name", "myname", "your name", "user", "username", "hello", "hi", "hey", "blah", "lorem", "ipsum",
  "lorem ipsum", "foo", "bar", "foobar", "aaa", "aaaa", "xxx", "xxxx", "na", "n/a", "none", "nil", "null", "undefined", "nothing",
  "something", "anything", "random", "idk", "ok", "okay", "yes", "no", "city", "role", "my city", "my role", "job", "work",
]);
const KEYBOARD_RUNS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890", "0987654321", "abcdefghij"];
// What the form shows as examples; typing them back isn't an answer.
const PLACEHOLDERS = ["ada lovelace", "you@domain.com", "product designer for ai tools", "github.com/you", "behance.net/you", "yourproduct.com", "linkedin.com/in/you"];

const compact = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// One character repeated, two characters alternating, or a stretch of a keyboard row.
function isMash(text: string) {
  const plain = compact(text);
  if (plain.length < 3) return false;
  if (new Set(plain).size === 1) return true;
  if (plain.length >= 4 && new Set(plain).size === 2 && /^(.)(.)(\1\2)+\1?$/.test(plain)) return true;
  // Only short answers: a long one may mention numbers or keys for real reasons.
  if (plain.length >= 4 && plain.length <= 16 && KEYBOARD_RUNS.some((row) => row.includes(plain) || plain.includes(row.slice(0, 6)))) return true;
  return false;
}

export function isJunkText(text: string) {
  const value = text.trim().toLowerCase();
  if (!value) return false;
  return JUNK_WORDS.has(value) || JUNK_WORDS.has(compact(value)) || isMash(value);
}

// A person's name: letters (any script), not digits or junk.
export function nameProblem(name: string) {
  const value = name.trim();
  if (!/\p{L}.*\p{L}/u.test(value) || /\d{2,}/.test(value) || isJunkText(value) || PLACEHOLDERS.includes(value.toLowerCase())) return "Please enter your real name.";
  return null;
}

export function emailProblem(email: string) {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  const junkDomain = ["test.com", "example.com", "abc.com", "xyz.com", "asdf.com", "domain.com", "email.com", "test.in", "fake.com", "dummy.com"].includes(domain);
  const testLocal = ["test", "testing", "abc", "abcd", "xyz", "asdf", "qwerty", "fake", "dummy", "sample", "aaa", "aaaa", "xxx", "none", "na"].includes(local);
  if (junkDomain || email.trim().toLowerCase() === "you@domain.com" || testLocal || isMash(local)) return "Please enter a valid email address you check.";
  return null;
}

export function phoneProblem(phone: string) {
  const digits = phone.replace(/\D/g, "").slice(-10);
  if (digits.length < 10) return null;
  if (new Set(digits).size <= 2 || "01234567890123456789".includes(digits) || "98765432109876543210".includes(digits)) return "Please enter a valid phone number.";
  return null;
}

// City, role and the like: real words, not junk or the example text.
export function shortTextProblem(text: string, what: string) {
  const value = text.trim();
  if (!/\p{L}{2,}/u.test(value) || isJunkText(value) || PLACEHOLDERS.includes(value.toLowerCase())) return `Please enter a valid ${what}.`;
  return null;
}

// The longer answers: enough real words, not one word or a key held down.
export function longTextProblem(text: string, what: string) {
  const value = text.trim();
  // A link to what they built is a real answer.
  if (/(https?:\/\/|www\.)\S+\.\S+|\b[\w-]+\.(com|dev|io|ai|app|in|org|net|world|lol|xyz|co)\b/i.test(value)) return null;
  const words = value.toLowerCase().split(/\s+/).filter((word) => /\p{L}/u.test(word));
  const distinct = new Set(words);
  const nonsense = words.filter((word) => word.length >= 6 && !/[aeiouy]/i.test(word) && /^[a-z]+$/i.test(word)).length;
  if (isJunkText(value) || words.length < 2 || distinct.size === 1 || new Set(compact(value)).size < 5 || (words.length && nonsense / words.length >= 0.5)) {
    return `Please write a real answer for ${what}.`;
  }
  return null;
}

// Links to their work and LinkedIn: not example sites, and not the example "linkedin.com/in/you".
export function linkProblem(url: string) {
  try {
    const parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    if (["example.com", "test.com", "abc.com", "xyz.com", "asdf.com", "domain.com", "yourproduct.com", "localhost"].includes(host)) return "Please enter a real link to your work.";
    if (["github.com", "behance.net", "dribbble.com"].includes(host) && (path === "/you" || isJunkText(path.slice(1)))) return "Please enter a real link to your work.";
    if (!host.includes(".")) return "Please enter a real link to your work.";
  } catch {
    return "Please enter a real link to your work.";
  }
  return null;
}

export function linkedinProblem(url: string) {
  const slug = (url.toLowerCase().match(/linkedin\.com\/in\/([^/?#\s]+)/)?.[1] ?? "").trim();
  if (!slug || slug === "you" || isJunkText(slug) || slug.length < 3) return "Please enter your real LinkedIn profile link.";
  return null;
}
