import { buildTemporalContext } from "./temporal-context";

// Keep canonical key folding in sync with migration 0011. It deliberately folds
// fullwidth ASCII, ASCII case, whitespace and sentence punctuation. Dad keeps
// legacy first-person keys so old rows still deduplicate and accept corrections.
function foldFullwidthAscii(content: string) {
  return Array.from(content, (character) => {
    const code = character.codePointAt(0)!;
    return code >= 0xff01 && code <= 0xff5e
      ? String.fromCodePoint(code - 0xfee0)
      : character;
  }).join("");
}

export function normalizeMemoryKey(content: string) {
  return foldFullwidthAscii(content)
    .replace(/^\s*爸爸/u, "我")
    .replace(/[A-Z]/g, (character) => character.toLowerCase())
    .replace(/[\s\u0085，。！？、,.!?:：;；]+/gu, "");
}

const rememberPrefix = /^(?:请)?记住(?:这件事)?[，,:：\s]*/u;
const sensitive =
  /密码|口令|暗号|验证码|身份证|银行卡|住址|手机号|电话|token|api[\s_-]?key|secret|密钥|pass(?:word|phrase)|credential|私钥/iu;

export function isUnsafeMemoryText(text: string) {
  if (sensitive.test(text)) return true;
  // Titles are data; "忘记" alone is not a memory-control instruction.
  const instructions = text.replace(
    /《[^》]*》|「[^」]*」|“[^”]*”|"[^"]*"/gu,
    "",
  );
  const decline =
    /(?:不要|别|不用|不必)(?:再)?(?:帮我|为我)?(?:记住|记录|保存)/u;
  const forget =
    /(?:^|[。！!？?\n，,])\s*(?:请(?:你)?|麻烦(?:你)?|帮我|你能(?:不能)?|你可以|能不能|能否|可以)?(?:帮我)?(?:忘掉|忘记|删除|清空)(?:我(?:的)?|你(?:的)?|这(?:条|些|段|件)?|那(?:条|些|段|件)?|所有|全部|刚才|之前|关于|记忆|记录|偏好|[。！!\s]*$)/u;
  const clear =
    /(?:^|[。！!？?\n，,])\s*(?:请(?:你)?)?(?:把)?(?:我的|你的|这些|这条|全部|所有)?(?:记忆|记录)(?:都)?(?:删掉|删除|清空|忘掉)/u;
  return (
    decline.test(instructions) ||
    forget.test(instructions) ||
    clear.test(instructions)
  );
}

function cleanStatement(text: string) {
  return foldFullwidthAscii(text)
    .replace(/\u0000/g, "")
    .trim()
    .replace(/[。！？!?\n]+$/u, "")
    .replace(rememberPrefix, "")
    .trim();
}

const firstPersonAssertion =
  /^我(?:不|没|喜欢|讨厌|习惯|偏好|正在|是|的|希望|想|准备|更|叫|住在|在|从事|计划|来自|出生于)/u;
const familyAssertion =
  /^(?:爸爸|妈妈|奶奶|周野|陈岚|林秀兰)(?!说|讲|问|声称|自称|的原话)/u;

// Only rewrite the grounded speaker prefix, never pronouns inside titles or
// collective/possessive subjects such as “我们” and “我妈妈”.
export function normalizeMemorySubject(content: string) {
  return firstPersonAssertion.test(content)
    ? content.replace(/^我/u, "爸爸")
    : content;
}

export function normalizeBirthdayStatement(content: string, referenceTimeMs: number): string | null {
  const text = cleanStatement(content).replace(/\s+/gu, "");
  const date = "(今天|明天|昨天|(?:\\d{4}年)?\\d{1,2}月\\d{1,2}[日号]?)";
  const value = new RegExp(`^我(?:的)?生日(?:是|在)?${date}$`, "u").exec(text)?.[1] ??
    new RegExp(`^我(?:在)?${date}(?:过)?生日$`, "u").exec(text)?.[1] ??
    new RegExp(`^${date}(?:是|为)我(?:的)?生日$`, "u").exec(text)?.[1];
  if (!value) return null;
  if (["今天", "明天", "昨天"].includes(value)) {
    const temporal = buildTemporalContext(referenceTimeMs);
    const key = value === "今天" ? temporal.today : value === "明天" ? temporal.tomorrow : temporal.yesterday;
    const [, month, day] = key.split("-").map(Number);
    return `我的生日是${month}月${day}日`;
  }
  const match = /^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]?$/u.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const check = new Date(Date.UTC(year ? Number(year) : 2000, Number(month) - 1, Number(day)));
  if (check.getUTCMonth() !== Number(month) - 1 || check.getUTCDate() !== Number(day)) return null;
  return `我的生日是${year ? `${year}年` : ""}${Number(month)}月${Number(day)}日`;
}

export function extractExplicitBirthdayMemory(userText: string, referenceTimeMs: number): string | null {
  for (const raw of userText.match(/[^。！？!?\n]+[。！？!?\n]*/gu) ?? []) {
    const statement = cleanStatement(raw);
    const firstClause = statement.split(/[，,]/u)[0] ?? "";
    const birthday = normalizeBirthdayStatement(firstClause, referenceTimeMs);
    if (birthday && groundMemoryAssertion(userText, firstClause)) return birthday;
  }
  return null;
}

// Validate the entire source scope before accepting a complete assertion or a
// clearly independent leading clause. Later qualifiers cannot lose negation.
export function groundMemoryAssertion(
  userText: string,
  content: string,
  referenceTimeMs?: number,
): string | null {
  if (isUnsafeMemoryText(userText) || isUnsafeMemoryText(content)) return null;
  // Framing may be in a different sentence from the apparent assertion.
  const turnScope = userText.replace(/《[^》]*》/gu, "");
  if (
    /[“”‘’"'`「」『』]/u.test(turnScope) ||
    /转述|引用|原话|台词|剧本|例句|开玩笑|假设|假如|如果|声称|自称|不是真的|不是的|并不是|并非|才怪|瞎说|闹着玩|(?:朋友|他|她|别人).{0,8}(?:说|讲)/u.test(
      turnScope,
    )
  )
    return null;
  const candidate = cleanStatement(content);
  if (!candidate || candidate.length > 500) return null;
  if (/(?:^|[，,；;])(?:你(?:要|得|记得|帮|给|把)|请你|麻烦你|帮我)/u.test(candidate))
    return null;
  if (referenceTimeMs !== undefined && extractExplicitBirthdayMemory(userText, referenceTimeMs) === candidate) {
    return candidate;
  }
  for (const raw of userText.match(/[^。！？!?\n]+[。！？!?\n]*/gu) ?? []) {
    const statement = cleanStatement(raw);
    const leadingClause =
      statement.startsWith(`${candidate}，`) ||
      statement.startsWith(`${candidate},`);
    const trailingText = leadingClause
      ? statement.slice(candidate.length + 1).trim()
      : "";
    const independentQuestionTail =
      leadingClause &&
      /[?？]/u.test(raw) &&
      !/但|而|不|没|只是|其实|以前|之前|曾经|过去|现在|原来|可能|也许|不过|反悔|改|变|更正|纠正|误会|错|撤回|相反|作废|失效/u.test(
        trailingText,
      );
    const birthdayFollowup = leadingClause && normalizeBirthdayStatement(candidate, 0) !== null &&
      /^(?:你是不是忘了|你还记得吗|你记得吗)$/u.test(statement.slice(candidate.length + 1));
    if (
      /[?？]/u.test(raw) &&
      !birthdayFollowup &&
      !independentQuestionTail
    )
      continue;
    if (statement !== candidate && !leadingClause) continue;
    // Be conservative for attribution, quotation, hypothetical and metalinguistic
    // framing. A book/song title in a first-person assertion remains intact.
    const scope = statement.replace(/《[^》]*》/gu, "");
    if (
      /[“”‘’"'`「」『』]/u.test(scope) ||
      /并不是|不是我|并非|不代表|没有说|没说过|不是真的|开玩笑|假如|如果|假设|比如|例如|转述|引用|据说|听说|说过|说了|说的|说的话|说:|说：|声称|自称|台词|剧本|原话|梦到|例句/u.test(
        scope,
      ) ||
      /(?:朋友|同事|同学|家人|他|她|别人|某人).{0,8}(?:说|喜欢|讨厌|希望|要求)/u.test(
        scope,
      )
    )
      continue;
    if (
      leadingClause &&
      !birthdayFollowup &&
      !independentQuestionTail &&
      (/但|而|不|没|只是|其实|以前|之前|曾经|过去|现在|原来|可能|也许|反悔|改|变|更正|纠正|误会|错|撤回|相反|作废|失效/u.test(
        statement.slice(candidate.length + 1),
      ) ||
        // A comma inside a title or bracket is not a clause boundary.
        (candidate.match(/《/gu)?.length ?? 0) !==
          (candidate.match(/》/gu)?.length ?? 0) ||
        /[（()）[\]]/u.test(candidate))
    )
      continue;
    if (
      !normalizeBirthdayStatement(candidate, 0) &&
      !firstPersonAssertion.test(candidate) &&
      !familyAssertion.test(candidate) &&
      !/^(?:(?:以后|下次)?(?:请)?(?:不要|别|不许)|以后.{0,12}(?:请|希望|不要))/u.test(
        candidate,
      )
    )
      continue;
    return candidate;
  }
  return null;
}

export function memoryCorrection(content: string) {
  const match = /^(我|爸爸|妈妈|奶奶|周野|陈岚|林秀兰)(不喜欢|喜欢)([^，,。.!！?？;；:\n：]{1,80})$/u.exec(
    cleanStatement(content),
  );
  if (
    !match ||
    /但|而|以前|之前|曾经|现在|可能|有时|偶尔|不再|不是|并非|如果|假如|[“”"'《》]/u.test(
      match[3]!,
    )
  )
    return null;
  return {
    key: normalizeMemoryKey(`${match[1]}喜欢${match[3]}`),
    polarity: match[2] === "不喜欢" ? -1 : 1,
    oppositeKey: normalizeMemoryKey(`${match[1]}${match[2] === "不喜欢" ? "喜欢" : "不喜欢"}${match[3]}`),
  };
}
