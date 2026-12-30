// Keeps National IDs and PINs out of transcripts, including digits said as words.
const words = new Set((
  "zero oh one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen " +
  "twenty thirty forty fifty sixty seventy eighty ninety hundred double triple " +
  "صفر واحد واحده وحده اثنين اثنان ثنين اتنين ثلاثه ثلاث تلاته تلات اربعه اربع خمسه خمس سته ست سبعه سبع ثمانيه ثمان ثمانه تمانيه تمنيه تسعه تسع " +
  "عشره عشر عشرين عشرون ثلاثين ثلاثون اربعين اربعون خمسين خمسون ستين ستون سبعين سبعون ثمانين ثمانون تسعين تسعون ميه مئه مايه"
).split(" "));

function isNumberWord(token) {
  const plain = token.toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/[^\p{L}]/gu, "");
  return words.has(plain) || (plain.startsWith("و") && words.has(plain.slice(1)));
}

const hasDigit = (text) => /\p{Nd}/u.test(text);

function longestNumberRun(text) {
  let run = 0;
  let longest = 0;
  for (const token of text.split(/[\s\-،,.]+/).filter(Boolean)) {
    run = isNumberWord(token) || hasDigit(token) ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return longest;
}

// `verifying` covers the time before the caller is verified and just after it,
// because speech-to-text can arrive late. Returns { text } or { hidden: true }.
export function redactLine(role, text, verifying) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (role === "caller" && verifying) {
    if (hasDigit(clean) || clean.split(/[\s\-،,.]+/).some(isNumberWord)) return { hidden: true, text: "" };
    return { text: clean };
  }
  if (role === "caller" || verifying) {
    if (longestNumberRun(clean) >= 4) return { hidden: true, text: "" };
    return { text: clean.replace(/\p{Nd}(?:[\s\-.,،]*\p{Nd}){3,}/gu, "••••") };
  }
  // The agent may read a balance after verification, but never an ID number.
  return { text: clean.replace(/\p{Nd}(?:[\s-]*\p{Nd}){7,}/gu, "••••") };
}
