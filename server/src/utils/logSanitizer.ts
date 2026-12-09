const REDACTED = "[REDACTED]";
const OMITTED = "[Omitted]";
const UNREADABLE = "[Unreadable]";
const MAX_SANITIZE_DEPTH = 12;

export interface SanitizeOptions {
  includeStack?: boolean;
}

/**
 * Exact normalized keys (lowercase alphanumeric only) that always contain credentials or secrets.
 * Deliberately excludes non-secret telemetry names like `key`, `tokenCount`, or `maxOutputTokens`.
 */
const SENSITIVE_EXACT_KEYS = new Set<string>([
  "password",
  "passwd",
  "pwd",
  "pass",
  "token",
  "jwt",
  "jwttoken",
  "jwtsecret",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "sessiontoken",
  "bearertoken",
  "resettoken",
  "verificationtoken",
  "csrftoken",
  "xsrftoken",
  "bearer",
  "authorization",
  "proxyauthorization",
  "authheader",
  "secret",
  "authsecret",
  "apisecret",
  "clientsecret",
  "cloudinarysecret",
  "cloudinaryapisecret",
  "cloudinarykey",
  "apikey",
  "geminiapikey",
  "geminikey",
  "googleapikey",
  "googlekey",
  "cloudinaryapikey",
  "xapikey",
  "xgoogapikey",
  "xauthtoken",
  "xaccesstoken",
  "xsessiontoken",
  "privatekey",
  "signingkey",
  "encryptionkey",
  "secretkey",
  "cookie",
  "cookies",
  "setcookie",
  "mongouri",
  "mongodburi",
  "mongourl",
  "mongodburl",
  "redisurl",
  "databaseurl",
  "dburi",
  "dburl",
  "connectionstring",
  "cloudinaryurl",
  "credential",
  "credentials",
]);

/**
 * Compound normalized key suffixes that identify credential-bearing fields across snake_case,
 * camelCase, kebab-case, and UPPER_SNAKE_CASE variants.
 */
const SENSITIVE_KEY_SUFFIXES = new Set<string>([
  "password",
  "passwd",
  "secret",
  "authsecret",
  "apikey",
  "apisecret",
  "privatekey",
  "secretkey",
  "signingkey",
  "encryptionkey",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "sessiontoken",
  "bearertoken",
  "jwttoken",
  "resettoken",
  "verificationtoken",
  "csrftoken",
  "xsrftoken",
  "cloudinarykey",
  "geminikey",
  "googlekey",
  "mongouri",
  "mongodburi",
  "mongourl",
  "mongodburl",
  "redisurl",
  "connectionstring",
  "databaseurl",
]);

/**
 * Raw HTTP transport/socket objects on library errors (e.g., Axios/Node) that may hold raw
 * request headers or unserializable handles and should never be dumped into application logs.
 */
const OMITTED_TRANSPORT_KEYS = new Set<string>([
  "request",
  "req",
  "res",
  "socket",
  "agent",
  "_httpmessage",
  "clientrequest",
  "incomingmessage",
]);

const SENSITIVE_COMPOUND_PREFIXES = new Set<string>([
  "user",
  "admin",
  "service",
  "client",
  "app",
  "api",
  "auth",
  "account",
  "member",
  "system",
  "internal",
  "external",
  "partner",
  "master",
  "root",
  "db",
  "database",
  "server",
  "backend",
  "oauth",
  "webhook",
  "provider",
  "primary",
  "secondary",
  "current",
  "new",
  "old",
  "confirm",
  "temp",
  "temporary",
  "custom",
  "device",
  "session",
  "signing",
  "encryption",
  "private",
  "secret",
  "my",
  "test",
  "dev",
  "prod",
  "staging",
  "cloudinary",
  "gemini",
  "google",
  "mongo",
  "mongodb",
  "redis",
]);

const CONCATENATED_SENSITIVE_SUFFIXES = [
  ...Array.from(SENSITIVE_KEY_SUFFIXES),
  "token",
  "pwd",
].sort((a, b) => b.length - a.length);

const splitIdentifierWords = (key: string): string[] => {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return spaced
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
};

/**
 * Returns true if an object property name represents a secret, credential, or auth header.
 * Matches exact sensitive keys, camelCase/snake_case/kebab-case compound suffixes,
 * and curated lowercase concatenated compound secret forms without false positives
 * on safe telemetry/boundary identifiers (e.g. `notpassword`, `tokenCount`, `publicKey`).
 */
export const isSensitiveKey = (key: string): boolean => {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!normalized) {
    return false;
  }

  if (SENSITIVE_EXACT_KEYS.has(normalized)) {
    return true;
  }

  for (const suffix of CONCATENATED_SENSITIVE_SUFFIXES) {
    if (normalized.length > suffix.length && normalized.endsWith(suffix)) {
      const prefix = normalized.slice(0, normalized.length - suffix.length);
      if (SENSITIVE_COMPOUND_PREFIXES.has(prefix)) {
        return true;
      }
    }
  }

  const words = splitIdentifierWords(key);
  if (words.length <= 1) {
    return false;
  }

  let suffix = "";
  for (let i = words.length - 1; i >= 1; i -= 1) {
    suffix = words[i] + suffix;
    if (SENSITIVE_KEY_SUFFIXES.has(suffix)) {
      return true;
    }
  }

  return false;
};

const QUOTED_KEY_PREFIX_REGEX =
  /((?:"([A-Za-z0-9_.-]+)"|'([A-Za-z0-9_.-]+)'|(?<![A-Za-z0-9_-])([A-Za-z][A-Za-z0-9_.-]*))\s*[:=]\s*)(["'])/g;

/**
 * Deterministic O(n) scanner for quoted secret key-value pairs.
 * Identifies quoted or boundary-delimited keys whose `isSensitiveKey()` check succeeds
 * followed by an opening quote, skips escaped characters without copying secret bytes,
 * and uses an explicit `closingQuoteFound` flag to distinguish terminated vs. unterminated values.
 */
const redactQuotedKeyValue = (input: string): string => {
  let result = "";
  let lastIndex = 0;
  QUOTED_KEY_PREFIX_REGEX.lastIndex = 0;

  try {
    let match: RegExpExecArray | null;
    while ((match = QUOTED_KEY_PREFIX_REGEX.exec(input)) !== null) {
      const keyName = match[2] ?? match[3] ?? match[4] ?? "";
      if (!isSensitiveKey(keyName)) {
        continue;
      }

      const prefix = match[1];
      const quote = match[5];
      const matchStart = match.index;

      result += input.slice(lastIndex, matchStart);

      let i = QUOTED_KEY_PREFIX_REGEX.lastIndex;
      const len = input.length;
      let closingQuoteFound = false;

      while (i < len) {
        const ch = input[i];
        if (ch === "\\") {
          i += 2;
          continue;
        }
        if (ch === quote) {
          closingQuoteFound = true;
          i += 1;
          break;
        }
        i += 1;
      }

      if (closingQuoteFound) {
        result += `${prefix}${quote}${REDACTED}${quote}`;
      } else {
        result += `${prefix}${quote}${REDACTED}`;
      }

      const nextIndex = Math.min(i, len);
      lastIndex = nextIndex;
      QUOTED_KEY_PREFIX_REGEX.lastIndex = nextIndex;
    }

    result += input.slice(lastIndex);
    return result;
  } finally {
    QUOTED_KEY_PREFIX_REGEX.lastIndex = 0;
  }
};

const COOKIE_HEADER_PREFIX_REGEX =
  /(?<![A-Za-z0-9_-])(set-cookie|cookie)([ \t]*[:=][ \t]*)/gi;

const SAFE_SET_COOKIE_FLAGS = new Set<string>([
  "httponly",
  "secure",
  "partitioned",
]);

const SAFE_SET_COOKIE_VALUE_ATTRS = new Set<string>([
  "path",
  "domain",
  "expires",
  "max-age",
  "samesite",
  "priority",
]);

const COOKIE_TOKEN_NAME_EQUALS_REGEX =
  /^[ \t]*[A-Za-z0-9!#$%&'*+.^_`|~-]+[ \t]*=/;

const EMBEDDED_NEXT_HEADER_STICKY_REGEX =
  /[ \t]*\|[ \t]*(?:set-cookie|cookie|authorization|proxy-authorization|x-[a-z0-9-]+)[ \t]*:/iy;

/**
 * Checks whether a matched `Cookie` / `Set-Cookie` prefix begins at a header-like
 * boundary (line start or structural delimiter) rather than inside ordinary prose.
 */
const isStructuralHeaderStart = (input: string, matchStart: number): boolean => {
  if (matchStart === 0) {
    return true;
  }

  let cursor = matchStart - 1;
  while (cursor >= 0 && (input[cursor] === " " || input[cursor] === "\t")) {
    cursor -= 1;
  }

  if (cursor < 0) {
    return true;
  }

  const prev = input[cursor];
  return (
    prev === "\n" ||
    prev === "\r" ||
    prev === '"' ||
    prev === "'" ||
    prev === "|" ||
    prev === "{" ||
    prev === "," ||
    prev === ";" ||
    prev === "(" ||
    prev === "[" ||
    prev === ":"
  );
};

const isEscapedAt = (text: string, index: number): boolean => {
  let backslashes = 0;
  let i = index - 1;
  while (i >= 0 && text[i] === "\\") {
    backslashes += 1;
    i -= 1;
  }
  return backslashes % 2 === 1;
};

const isAsciiAlnum = (ch: string): boolean => {
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122)
  );
};

/**
 * Scans the current line up to `matchStart` to determine if the header prefix
 * begins inside an enclosing `"..."` or `'...'` string (e.g., JSON or quoted prose).
 */
const getEnclosingQuote = (
  input: string,
  matchStart: number
): '"' | "'" | null => {
  let lineStart = matchStart - 1;
  while (
    lineStart >= 0 &&
    input[lineStart] !== "\n" &&
    input[lineStart] !== "\r"
  ) {
    lineStart -= 1;
  }
  lineStart += 1;

  let openQuote: '"' | "'" | null = null;
  for (let i = lineStart; i < matchStart; i += 1) {
    const ch = input[i];
    if (ch !== '"' && ch !== "'") {
      continue;
    }
    if (isEscapedAt(input, i)) {
      continue;
    }
    if (openQuote === ch) {
      if (
        ch === "'" &&
        i > lineStart &&
        isAsciiAlnum(input[i - 1]) &&
        i + 1 < input.length &&
        isAsciiAlnum(input[i + 1])
      ) {
        continue;
      }
      openQuote = null;
    } else if (openQuote === null) {
      if (ch === "'" && i > lineStart && isAsciiAlnum(input[i - 1])) {
        continue;
      }
      openQuote = ch;
    }
  }

  return openQuote;
};

/**
 * If a quote token starts at `start` (e.g., `"RAW_SECRET"` after `Cookie: `), returns the index
 * immediately after its matching closing quote, or `-1` if unterminated on the line.
 */
const findQuotedTokenEnd = (input: string, start: number): number => {
  const quote = input[start];
  if (quote !== '"' && quote !== "'") {
    return -1;
  }

  for (let i = start + 1; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === "\r" || ch === "\n") {
      return -1;
    }
    if (ch === quote && !isEscapedAt(input, i)) {
      return i + 1;
    }
  }

  return -1;
};

/**
 * Checks whether index `i` opens a cookie-value quote (either `"..."`/`'...'` or
 * JSON-escaped `\"...\"`/`\'...\'` when inside an enclosing quote).
 */
const matchCookieQuoteStart = (
  text: string,
  index: number,
  allowEscapedQuote: boolean
): { quote: '"' | "'"; escaped: boolean; advance: number } | null => {
  const ch = text[index];
  if (ch === '"' || ch === "'") {
    return { quote: ch, escaped: isEscapedAt(text, index), advance: 1 };
  }
  if (
    allowEscapedQuote &&
    ch === "\\" &&
    index + 1 < text.length &&
    (text[index + 1] === '"' || text[index + 1] === "'") &&
    !isEscapedAt(text, index)
  ) {
    return { quote: text[index + 1] as '"' | "'", escaped: true, advance: 2 };
  }
  return null;
};

/**
 * Finds the end of a cookie header line without crossing newlines, subsequent
 * pipe-delimited headers, or verified enclosing JSON/prose string boundaries.
 */
const findHeaderLineEnd = (
  input: string,
  start: number,
  enclosingQuote: '"' | "'" | null
): number => {
  let i = start;
  const len = input.length;
  let openQuote: '"' | "'" | null = null;
  let openQuoteEscaped = false;
  let sawEqualsSinceSegmentStart = false;
  let onlyWhitespaceAfterEquals = false;

  while (i < len) {
    const ch = input[i];

    if (ch === "\r" || ch === "\n") {
      break;
    }

    if (openQuote !== null) {
      if (
        enclosingQuote !== null &&
        openQuoteEscaped &&
        ch === enclosingQuote &&
        !isEscapedAt(input, i)
      ) {
        break;
      }
      if (ch === openQuote && isEscapedAt(input, i) === openQuoteEscaped) {
        openQuote = null;
      }
      i += 1;
      continue;
    }

    if (enclosingQuote !== null && ch === enclosingQuote && !isEscapedAt(input, i)) {
      if (
        !(
          ch === "'" &&
          i > start &&
          isAsciiAlnum(input[i - 1]) &&
          i + 1 < len &&
          isAsciiAlnum(input[i + 1])
        )
      ) {
        break;
      }
    }

    if (ch === "|" && i > start) {
      let pipeStart = i;
      while (pipeStart > start && (input[pipeStart - 1] === " " || input[pipeStart - 1] === "\t")) {
        pipeStart -= 1;
      }
      EMBEDDED_NEXT_HEADER_STICKY_REGEX.lastIndex = pipeStart;
      if (EMBEDDED_NEXT_HEADER_STICKY_REGEX.test(input)) {
        return pipeStart;
      }
    }

    if (sawEqualsSinceSegmentStart && onlyWhitespaceAfterEquals) {
      const opened = matchCookieQuoteStart(input, i, enclosingQuote !== null);
      if (opened) {
        openQuote = opened.quote;
        openQuoteEscaped = opened.escaped;
        i += opened.advance;
        continue;
      }
    }

    if (ch === ";") {
      sawEqualsSinceSegmentStart = false;
      onlyWhitespaceAfterEquals = false;
      i += 1;
      continue;
    }

    if (ch === "=" && !sawEqualsSinceSegmentStart) {
      sawEqualsSinceSegmentStart = true;
      onlyWhitespaceAfterEquals = true;
      i += 1;
      continue;
    }

    if (sawEqualsSinceSegmentStart && ch !== " " && ch !== "\t") {
      onlyWhitespaceAfterEquals = false;
    }

    i += 1;
  }

  return i;
};

/**
 * Splits a cookie header line on `;` while ignoring semicolons inside quoted values.
 */
const splitQuotedSemicolonSegments = (
  headerBody: string,
  allowEscapedQuote = true
): string[] => {
  const segments: string[] = [];
  let segStart = 0;
  let openQuote: '"' | "'" | null = null;
  let openQuoteEscaped = false;
  let sawEquals = false;
  let onlyWsAfterEquals = false;

  for (let i = 0; i < headerBody.length; i += 1) {
    const ch = headerBody[i];

    if (openQuote !== null) {
      if (ch === openQuote && isEscapedAt(headerBody, i) === openQuoteEscaped) {
        openQuote = null;
      }
      continue;
    }

    if (sawEquals && onlyWsAfterEquals) {
      const opened = matchCookieQuoteStart(headerBody, i, allowEscapedQuote);
      if (opened) {
        openQuote = opened.quote;
        openQuoteEscaped = opened.escaped;
        if (opened.advance === 2) {
          i += 1;
        }
        continue;
      }
    }

    if (ch === ";") {
      segments.push(headerBody.slice(segStart, i));
      segStart = i + 1;
      sawEquals = false;
      onlyWsAfterEquals = false;
      continue;
    }

    if (ch === "=" && !sawEquals) {
      sawEquals = true;
      onlyWsAfterEquals = true;
      continue;
    }

    if (sawEquals && ch !== " " && ch !== "\t") {
      onlyWsAfterEquals = false;
    }
  }

  segments.push(headerBody.slice(segStart));
  return segments;
};

const splitLeadingTrailingWs = (
  segment: string
): { leading: string; core: string; trailing: string } => {
  let start = 0;
  while (start < segment.length && (segment[start] === " " || segment[start] === "\t")) {
    start += 1;
  }

  let end = segment.length;
  while (end > start && (segment[end - 1] === " " || segment[end - 1] === "\t")) {
    end -= 1;
  }

  return {
    leading: segment.slice(0, start),
    core: segment.slice(start, end),
    trailing: segment.slice(end),
  };
};

const isRedactedToken = (core: string): boolean =>
  core === REDACTED ||
  core === `"${REDACTED}"` ||
  core === `'${REDACTED}'`;

const redactCookiePairSegment = (segment: string): string => {
  const { leading, core, trailing } = splitLeadingTrailingWs(segment);
  if (!core || isRedactedToken(core)) {
    return segment;
  }

  const eqIndex = core.indexOf("=");
  if (eqIndex === -1) {
    return `${leading}${REDACTED}${trailing}`;
  }

  const namePart = core.slice(0, eqIndex);
  const rawVal = core.slice(eqIndex + 1);
  let valWsLen = 0;
  while (
    valWsLen < rawVal.length &&
    (rawVal[valWsLen] === " " || rawVal[valWsLen] === "\t")
  ) {
    valWsLen += 1;
  }

  const afterEqWs = rawVal.slice(0, valWsLen);
  const valPart = rawVal.slice(valWsLen);
  if (isRedactedToken(valPart)) {
    return segment;
  }

  return `${leading}${namePart}=${afterEqWs}${REDACTED}${trailing}`;
};

/**
 * Splits comma-folded cookie segments (both `Set-Cookie` and comma-delimited `Cookie` pairs)
 * without breaking quoted values or HTTP `Expires=Day, DD Mon ...` dates.
 */
const splitCommaFoldedSegments = (
  rawBody: string,
  allowEscapedQuote = true
): string[] => {
  const parts: string[] = [];
  let partStart = 0;
  let openQuote: '"' | "'" | null = null;
  let openQuoteEscaped = false;
  let sawEquals = false;
  let onlyWsAfterEquals = false;

  for (let i = 0; i < rawBody.length; i += 1) {
    const ch = rawBody[i];

    if (openQuote !== null) {
      if (ch === openQuote && isEscapedAt(rawBody, i) === openQuoteEscaped) {
        openQuote = null;
      }
      continue;
    }

    if (sawEquals && onlyWsAfterEquals) {
      const opened = matchCookieQuoteStart(rawBody, i, allowEscapedQuote);
      if (opened) {
        openQuote = opened.quote;
        openQuoteEscaped = opened.escaped;
        if (opened.advance === 2) {
          i += 1;
        }
        continue;
      }
    }

    if (ch === ";") {
      sawEquals = false;
      onlyWsAfterEquals = false;
      continue;
    }

    if (ch === "=" && !sawEquals) {
      sawEquals = true;
      onlyWsAfterEquals = true;
      continue;
    }

    if (sawEquals && ch !== " " && ch !== "\t") {
      onlyWsAfterEquals = false;
    }

    if (ch === ",") {
      let nextDelim = i + 1;
      while (
        nextDelim < rawBody.length &&
        rawBody[nextDelim] !== ";" &&
        rawBody[nextDelim] !== ","
      ) {
        nextDelim += 1;
      }
      const candidate = rawBody.slice(i + 1, nextDelim);
      if (COOKIE_TOKEN_NAME_EQUALS_REGEX.test(candidate)) {
        parts.push(rawBody.slice(partStart, i));
        partStart = i + 1;
        sawEquals = false;
        onlyWsAfterEquals = false;
      }
    }
  }

  parts.push(rawBody.slice(partStart));
  return parts;
};

const redactSingleSetCookie = (
  rawCookie: string,
  allowEscapedQuote: boolean,
  isCommaFoldedPart = false
): string => {
  const segments = splitQuotedSemicolonSegments(rawCookie, allowEscapedQuote);
  return segments
    .map((segment, index) => {
      if (index === 0) {
        if (isCommaFoldedPart) {
          const { core } = splitLeadingTrailingWs(segment);
          const eqIndex = core.indexOf("=");
          if (eqIndex !== -1) {
            const attrName = core.slice(0, eqIndex).trim().toLowerCase();
            if (SAFE_SET_COOKIE_VALUE_ATTRS.has(attrName)) {
              return segment;
            }
          }
        }
        return redactCookiePairSegment(segment);
      }

      const { leading, core, trailing } = splitLeadingTrailingWs(segment);
      if (!core || isRedactedToken(core)) {
        return segment;
      }

      const eqIndex = core.indexOf("=");
      if (eqIndex === -1) {
        return SAFE_SET_COOKIE_FLAGS.has(core.toLowerCase())
          ? segment
          : `${leading}${REDACTED}${trailing}`;
      }

      const attrName = core.slice(0, eqIndex).trim().toLowerCase();
      if (SAFE_SET_COOKIE_VALUE_ATTRS.has(attrName)) {
        return segment;
      }

      return redactCookiePairSegment(segment);
    })
    .join(";");
};

const redactCookieHeaderLine = (
  headerNameLower: string,
  separator: string,
  rawBody: string,
  allowEscapedQuote: boolean
): string => {
  if (headerNameLower === "set-cookie") {
    return splitCommaFoldedSegments(rawBody, allowEscapedQuote)
      .map((item, partIndex) =>
        redactSingleSetCookie(item, allowEscapedQuote, partIndex > 0)
      )
      .join(",");
  }

  if (separator.includes("=")) {
    const firstDelimIdx = rawBody.search(/[;&\r\n]/);
    const firstChunk =
      firstDelimIdx === -1 ? rawBody : rawBody.slice(0, firstDelimIdx);
    if (!firstChunk.includes("=")) {
      const stopIdx = rawBody.search(/[;&,\s\r\n]/);
      const token = stopIdx === -1 ? rawBody : rawBody.slice(0, stopIdx);
      const tail = stopIdx === -1 ? "" : rawBody.slice(stopIdx);
      if (!token || isRedactedToken(token)) {
        return rawBody;
      }
      return `${REDACTED}${tail}`;
    }
  }

  return splitCommaFoldedSegments(rawBody, allowEscapedQuote)
    .map((part) =>
      splitQuotedSemicolonSegments(part, allowEscapedQuote)
        .map(redactCookiePairSegment)
        .join(";")
    )
    .join(",");
};

const startsWithCookiePairOrRedacted = (rawBody: string): boolean => {
  if (COOKIE_TOKEN_NAME_EQUALS_REGEX.test(rawBody)) {
    return true;
  }

  const { core } = splitLeadingTrailingWs(rawBody);
  return (
    core.startsWith(REDACTED) ||
    core.startsWith(`"${REDACTED}"`) ||
    core.startsWith(`'${REDACTED}'`)
  );
};

const hasCommaContinuedCookiePair = (input: string, commaIndex: number): boolean => {
  let nextDelim = commaIndex + 1;
  while (nextDelim < input.length) {
    const ch = input[nextDelim];
    if (ch === ";" || ch === "," || ch === "\r" || ch === "\n" || ch === '"') {
      break;
    }
    nextDelim += 1;
  }
  return COOKIE_TOKEN_NAME_EQUALS_REGEX.test(input.slice(commaIndex + 1, nextDelim));
};

/**
 * Deterministic O(n) scanner for `Cookie` and `Set-Cookie` header strings.
 * Redacts all cookie values across `;`-separated pairs and comma-folded `Cookie`/`Set-Cookie`
 * headers while preserving safe `Set-Cookie` attributes, separator whitespace, and idempotency.
 */
const redactCookieHeaders = (input: string): string => {
  let result = "";
  let lastIndex = 0;
  COOKIE_HEADER_PREFIX_REGEX.lastIndex = 0;

  try {
    let match: RegExpExecArray | null;
    while ((match = COOKIE_HEADER_PREFIX_REGEX.exec(input)) !== null) {
      const headerNameLower = match[1].toLowerCase();
      const separator = match[2];
      const matchStart = match.index;
      const valueStart = COOKIE_HEADER_PREFIX_REGEX.lastIndex;

      if (
        valueStart < input.length &&
        (input[valueStart] === '"' || input[valueStart] === "'")
      ) {
        const quotedEnd = findQuotedTokenEnd(input, valueStart);
        if (quotedEnd === -1) {
          continue;
        }
        let nextNonWs = quotedEnd;
        while (
          nextNonWs < input.length &&
          (input[nextNonWs] === " " || input[nextNonWs] === "\t")
        ) {
          nextNonWs += 1;
        }
        const nextCh = nextNonWs < input.length ? input[nextNonWs] : "";
        const continuesHeader =
          nextCh === ";" ||
          (nextCh === "," &&
            (headerNameLower === "set-cookie" ||
              (separator.includes(":") && hasCommaContinuedCookiePair(input, nextNonWs))));
        if (!continuesHeader) {
          continue;
        }
      }

      const enclosingQuote = getEnclosingQuote(input, matchStart);
      const lineEnd = findHeaderLineEnd(input, valueStart, enclosingQuote);
      const rawBody = input.slice(valueStart, lineEnd);

      if (
        !separator.includes("=") &&
        !isStructuralHeaderStart(input, matchStart) &&
        !startsWithCookiePairOrRedacted(rawBody)
      ) {
        continue;
      }

      result += input.slice(lastIndex, valueStart);
      result += redactCookieHeaderLine(
        headerNameLower,
        separator,
        rawBody,
        enclosingQuote !== null
      );

      lastIndex = lineEnd;
      COOKIE_HEADER_PREFIX_REGEX.lastIndex = lineEnd;
    }

    result += input.slice(lastIndex);
    return result;
  } finally {
    COOKIE_HEADER_PREFIX_REGEX.lastIndex = 0;
  }
};

const UNQUOTED_KEY_PREFIX_REGEX =
  /\b([A-Za-z][A-Za-z0-9_-]*)([ \t]*[:=][ \t]*)/g;

const SKIP_UNQUOTED_VALUE_STICKY_REGEX =
  /(?:[\s"'\[]|Bearer[ \t]+\[REDACTED\]|Basic[ \t]+\[REDACTED\])/iy;

/**
 * Deterministic O(n) scanner for unquoted key=value / key: value secrets.
 * Skips non-sensitive prefixes (such as `"Error: "`) without swallowing subsequent
 * sensitive pairs on the same line, and remains idempotent on `[REDACTED]` / `Bearer [REDACTED]`.
 */
const redactUnquotedKeyValues = (input: string): string => {
  let result = "";
  let lastIndex = 0;
  UNQUOTED_KEY_PREFIX_REGEX.lastIndex = 0;

  try {
    let match: RegExpExecArray | null;
    while ((match = UNQUOTED_KEY_PREFIX_REGEX.exec(input)) !== null) {
      const keyName = match[1];
      const lowerKey = keyName.toLowerCase();
      if (
        lowerKey === "cookie" ||
        lowerKey === "set-cookie" ||
        !isSensitiveKey(keyName)
      ) {
        continue;
      }

      const valueStart = UNQUOTED_KEY_PREFIX_REGEX.lastIndex;
      if (valueStart >= input.length) {
        continue;
      }

      SKIP_UNQUOTED_VALUE_STICKY_REGEX.lastIndex = valueStart;
      if (SKIP_UNQUOTED_VALUE_STICKY_REGEX.test(input)) {
        continue;
      }

      let valueEnd = valueStart;
      while (valueEnd < input.length) {
        const ch = input[valueEnd];
        if (
          ch === "\r" ||
          ch === "\n" ||
          ch === "&" ||
          ch === ";" ||
          ch === "," ||
          ch === "}" ||
          ch === '"' ||
          ch === "'"
        ) {
          break;
        }
        valueEnd += 1;
      }

      if (valueEnd === valueStart) {
        continue;
      }

      result += input.slice(lastIndex, valueStart);
      result += REDACTED;
      lastIndex = valueEnd;
      UNQUOTED_KEY_PREFIX_REGEX.lastIndex = valueEnd;
    }

    result += input.slice(lastIndex);
    return result;
  } finally {
    UNQUOTED_KEY_PREFIX_REGEX.lastIndex = 0;
    SKIP_UNQUOTED_VALUE_STICKY_REGEX.lastIndex = 0;
  }
};

const URI_SCHEME_PREFIX_REGEX =
  /\b((?:mongodb(?:\+srv)?|cloudinary|rediss?|postgres(?:ql)?|mysql|amqps?|https?):\/\/)/gi;

const DELIMITED_PARAM_START_STICKY_REGEX = /[A-Za-z0-9_.-]+=/y;

/**
 * Deterministic O(n) scanner for URI userinfo credentials (`scheme://[user]:password@host`).
 * Supports empty usernames and unencoded password special characters (such as `&`, `;`, `,`,
 * and balanced parentheses) while stopping cleanly at query/path/fragment/log boundaries so
 * non-credential URLs and trailing diagnostics are not corrupted.
 */
const redactUriCredentials = (input: string): string => {
  let result = "";
  let lastIndex = 0;
  URI_SCHEME_PREFIX_REGEX.lastIndex = 0;

  try {
    let match: RegExpExecArray | null;
    while ((match = URI_SCHEME_PREFIX_REGEX.exec(input)) !== null) {
      const schemeEnd = URI_SCHEME_PREFIX_REGEX.lastIndex;
      const len = input.length;
      let i = schemeEnd;
      let openParens = 0;
      let firstColon = -1;
      let lastAt = -1;

      while (i < len) {
        const ch = input[i];
        if (
          ch === " " ||
          ch === "\t" ||
          ch === "\r" ||
          ch === "\n" ||
          ch === '"' ||
          ch === "'" ||
          ch === "`" ||
          ch === "<" ||
          ch === ">" ||
          ch === "/" ||
          ch === "?" ||
          ch === "#" ||
          ch === "{" ||
          ch === "}" ||
          ch === "[" ||
          ch === "]"
        ) {
          break;
        }

        if (ch === "(") {
          openParens += 1;
        } else if (ch === ")") {
          if (openParens === 0) {
            break;
          }
          openParens -= 1;
        } else if (ch === "&" || ch === ";" || ch === ",") {
          DELIMITED_PARAM_START_STICKY_REGEX.lastIndex = i + 1;
          if (DELIMITED_PARAM_START_STICKY_REGEX.test(input)) {
            break;
          }
        } else if (ch === ":" && firstColon === -1) {
          firstColon = i;
        } else if (ch === "@") {
          lastAt = i;
        }

        i += 1;
      }

      const stopIndex = i;
      const hasValidUserinfo =
        lastAt !== -1 &&
        firstColon !== -1 &&
        firstColon < lastAt &&
        lastAt > firstColon + 1 &&
        lastAt + 1 < stopIndex &&
        /^[A-Za-z0-9_-]/.test(input.slice(lastAt + 1, stopIndex));

      if (!hasValidUserinfo) {
        continue;
      }

      result += input.slice(lastIndex, schemeEnd);
      result += `${REDACTED}@`;
      lastIndex = lastAt + 1;
      URI_SCHEME_PREFIX_REGEX.lastIndex = lastAt + 1;
    }

    result += input.slice(lastIndex);
    return result;
  } finally {
    URI_SCHEME_PREFIX_REGEX.lastIndex = 0;
    DELIMITED_PARAM_START_STICKY_REGEX.lastIndex = 0;
  }
};

/**
 * Redacts connection-string credentials, API keys, JWTs, auth headers, and inline secrets
 * inside arbitrary string values (messages, stack traces, URLs, serialized JSON).
 */
export const redactString = (value: string): string => {
  // 1. Database, Redis, Cloudinary, and HTTP(S) URI embedded credentials
  let out = redactUriCredentials(value)
    // 2. Google / Gemini API keys (AIza...)
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, REDACTED)
    // 3. Bearer tokens in Authorization strings or credential-shaped Bearer tokens (including colons)
    .replace(
      /((?:Proxy-)?Authorization[ \t]*[:=][ \t]*Bearer[ \t]+)[^\s"',;}\]\[]+/gi,
      `$1${REDACTED}`
    )
    .replace(
      /\b(Bearer[ \t]+)(?!Bearer\b)(?=[A-Za-z0-9\-._~+/:]*(?:[0-9._~+/=-]|:[A-Za-z0-9\-._~+/])|[A-Za-z0-9]{16,})[A-Za-z0-9\-._~+/]+(?::[A-Za-z0-9\-._~+/]+)*=*/gi,
      `$1${REDACTED}`
    )
    // 4. Basic auth scheme in Authorization / Proxy-Authorization strings
    .replace(
      /\b((?:Proxy-)?Authorization[ \t]*[:=][ \t]*Basic[ \t]+)[A-Za-z0-9+/=]+/gi,
      `$1${REDACTED}`
    )
    // 5. Raw 3-segment JWTs even without Bearer prefix
    .replace(
      /\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g,
      REDACTED
    )
    // 6. Query parameters carrying keys, tokens, secrets, or URIs (aligned with isSensitiveKey)
    .replace(
      /([?&]([A-Za-z][A-Za-z0-9_.-]*)=)([^&#\s"'`]+)/g,
      (fullMatch, prefix: string, paramName: string, paramValue: string) => {
        if (paramValue === REDACTED) {
          return fullMatch;
        }
        return isSensitiveKey(paramName) || paramName.toLowerCase() === "key"
          ? `${prefix}${REDACTED}`
          : fullMatch;
      }
    );

  // 7. Quoted key-value pairs inside serialized JSON or structured log text
  out = redactQuotedKeyValue(out);

  // 8. Multi-cookie / Set-Cookie header lines
  out = redactCookieHeaders(out);

  // 9. Unquoted key=value / key: value pairs inside headers or inline error text (consistent with isSensitiveKey)
  return redactUnquotedKeyValues(out);
};

const setSafeProperty = (
  target: Record<string, unknown>,
  key: string,
  value: unknown
): void => {
  if (key === "__proto__") {
    Object.defineProperty(target, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    return;
  }
  target[key] = value;
};

const safeObjectKeys = (obj: object): string[] | null => {
  try {
    return Object.keys(obj);
  } catch {
    return null;
  }
};

const safeReadOwnProperty = (
  obj: object,
  key: string
): { ok: true; value: unknown } | { ok: false } => {
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (desc && "value" in desc) {
      return { ok: true, value: desc.value };
    }
    return { ok: true, value: (obj as Record<string, unknown>)[key] };
  } catch {
    return { ok: false };
  }
};

const safeReadProperty = (
  obj: unknown,
  key: string
): { ok: true; exists: boolean; value: unknown } | { ok: false } => {
  if (typeof obj !== "object" || obj === null) {
    return { ok: true, exists: false, value: undefined };
  }
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (desc && "value" in desc) {
      return { ok: true, exists: true, value: desc.value };
    }
    const exists = key in (obj as object);
    if (!exists) {
      return { ok: true, exists: false, value: undefined };
    }
    return { ok: true, exists: true, value: (obj as Record<string, unknown>)[key] };
  } catch {
    return { ok: false };
  }
};

const sanitizeOwnProperty = (
  obj: object,
  key: string,
  visited: WeakSet<object>,
  depth: number,
  options: SanitizeOptions
): unknown => {
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (OMITTED_TRANSPORT_KEYS.has(normalizedKey)) {
    return OMITTED;
  }
  if (isSensitiveKey(key)) {
    return REDACTED;
  }
  const prop = safeReadOwnProperty(obj, key);
  if (!prop.ok) {
    return UNREADABLE;
  }
  return sanitizeInternal(prop.value, visited, depth, options);
};

const shouldIncludeErrorStack = (options?: SanitizeOptions): boolean => {
  if (typeof options?.includeStack === "boolean") {
    return options.includeStack;
  }
  return process.env.NODE_ENV?.trim().toLowerCase() === "development";
};

/**
 * Retains a strictly allowlisted, sanitized summary of an HTTP client `error.response`
 * (`status`, `statusText`, sanitized `headers`, sanitized `data`) while dropping
 * transport-heavy handles (`config`, `request`, `socket`, `_httpMessage`).
 */
const sanitizeSafeErrorResponse = (
  responseVal: unknown,
  visited: WeakSet<object>,
  depth: number,
  options: SanitizeOptions
): unknown => {
  if (responseVal === null || typeof responseVal !== "object") {
    return sanitizeInternal(responseVal, visited, depth, options);
  }

  if (visited.has(responseVal)) {
    return "[Circular]";
  }

  visited.add(responseVal);
  try {
    const safeResponse: Record<string, unknown> = {};

    const statusProp = safeReadProperty(responseVal, "status");
    if (!statusProp.ok) {
      safeResponse.status = UNREADABLE;
    } else if (
      typeof statusProp.value === "number" &&
      Number.isFinite(statusProp.value)
    ) {
      safeResponse.status = statusProp.value;
    }

    const statusTextProp = safeReadProperty(responseVal, "statusText");
    if (!statusTextProp.ok) {
      safeResponse.statusText = UNREADABLE;
    } else if (typeof statusTextProp.value === "string" && statusTextProp.value) {
      safeResponse.statusText = redactString(statusTextProp.value);
    }

    const headersProp = safeReadProperty(responseVal, "headers");
    if (!headersProp.ok) {
      safeResponse.headers = UNREADABLE;
    } else if (headersProp.exists && headersProp.value !== undefined) {
      safeResponse.headers = sanitizeInternal(
        headersProp.value,
        visited,
        depth + 1,
        options
      );
    }

    const dataProp = safeReadProperty(responseVal, "data");
    if (!dataProp.ok) {
      safeResponse.data = UNREADABLE;
    } else if (dataProp.exists && dataProp.value !== undefined) {
      safeResponse.data = sanitizeInternal(
        dataProp.value,
        visited,
        depth + 1,
        options
      );
    }

    return safeResponse;
  } catch {
    return UNREADABLE;
  } finally {
    visited.delete(responseVal);
  }
};

const sanitizeErrorObject = (
  error: Error,
  visited: WeakSet<object>,
  depth: number,
  options: SanitizeOptions
): Record<string, unknown> => {
  visited.add(error);
  try {
    const nameProp = safeReadProperty(error, "name");
    const msgProp = safeReadProperty(error, "message");
    const stackProp = safeReadProperty(error, "stack");

    const sanitizedError: Record<string, unknown> = {
      name: !nameProp.ok
        ? UNREADABLE
        : typeof nameProp.value === "string"
          ? redactString(nameProp.value || "Error")
          : "Error",
      message: !msgProp.ok
        ? UNREADABLE
        : typeof msgProp.value === "string"
          ? redactString(msgProp.value)
          : msgProp.value === undefined
            ? ""
            : redactString(String(msgProp.value)),
    };

    if (shouldIncludeErrorStack(options)) {
      if (!stackProp.ok) {
        sanitizedError.stack = UNREADABLE;
      } else if (typeof stackProp.value === "string") {
        sanitizedError.stack = redactString(stackProp.value);
      }
    }

    const causeProp = safeReadProperty(error, "cause");
    if (!causeProp.ok) {
      sanitizedError.cause = UNREADABLE;
    } else if (causeProp.exists && causeProp.value !== undefined) {
      sanitizedError.cause = sanitizeInternal(
        causeProp.value,
        visited,
        depth + 1,
        options
      );
    }

    const errorsProp = safeReadProperty(error, "errors");
    if (!errorsProp.ok) {
      sanitizedError.errors = UNREADABLE;
    } else if (Array.isArray(errorsProp.value)) {
      sanitizedError.errors = sanitizeInternal(
        errorsProp.value,
        visited,
        depth + 1,
        options
      );
    }

    const keys = safeObjectKeys(error);
    if (keys !== null) {
      for (const k of keys) {
        if (k === "name" || k === "message" || k === "stack" || k === "cause" || k === "errors") {
          continue;
        }
        if (k === "response") {
          const responseProp = safeReadOwnProperty(error, k);
          setSafeProperty(
            sanitizedError,
            k,
            responseProp.ok
              ? sanitizeSafeErrorResponse(responseProp.value, visited, depth + 1, options)
              : UNREADABLE
          );
          continue;
        }
        setSafeProperty(
          sanitizedError,
          k,
          sanitizeOwnProperty(error, k, visited, depth + 1, options)
        );
      }
    }

    return sanitizedError;
  } finally {
    visited.delete(error);
  }
};

const sanitizeValue = (
  key: string,
  value: unknown,
  visited: WeakSet<object>,
  depth: number,
  options: SanitizeOptions
): unknown => {
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (OMITTED_TRANSPORT_KEYS.has(normalizedKey)) {
    return OMITTED;
  }
  if (isSensitiveKey(key)) {
    return REDACTED;
  }
  return sanitizeInternal(value, visited, depth, options);
};

const sanitizeInternal = (
  data: unknown,
  visited: WeakSet<object>,
  depth: number,
  options: SanitizeOptions
): unknown => {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === "string") {
    return redactString(data);
  }

  if (typeof data !== "object") {
    return data;
  }

  if (depth > MAX_SANITIZE_DEPTH) {
    return "[Max Depth Exceeded]";
  }

  try {
    if (data instanceof Date) {
      return Number.isNaN(data.getTime()) ? "Invalid Date" : data.toISOString();
    }

    if (data instanceof RegExp) {
      return data.toString();
    }

    if (data instanceof URL) {
      return redactString(data.toString());
    }

    if (Buffer.isBuffer(data) || ArrayBuffer.isView(data)) {
      return `[Binary byteLength=${data.byteLength}]`;
    }

    if (visited.has(data)) {
      return "[Circular]";
    }

    if (data instanceof Error) {
      return sanitizeErrorObject(data, visited, depth, options);
    }

    visited.add(data);
    try {
      if (Array.isArray(data)) {
        const sanitizedArray: unknown[] = [];
        for (let i = 0; i < data.length; i += 1) {
          const itemProp = safeReadOwnProperty(data, String(i));
          sanitizedArray.push(
            itemProp.ok
              ? sanitizeInternal(itemProp.value, visited, depth + 1, options)
              : UNREADABLE
          );
        }
        return sanitizedArray;
      }

      if (data instanceof Set) {
        return Array.from(data.values()).map((item) =>
          sanitizeInternal(item, visited, depth + 1, options)
        );
      }

      if (data instanceof Map) {
        const sanitizedMap: Record<string, unknown> = {};
        for (const [k, v] of data.entries()) {
          const keyStr = redactString(String(k));
          setSafeProperty(
            sanitizedMap,
            keyStr,
            sanitizeValue(keyStr, v, visited, depth + 1, options)
          );
        }
        return sanitizedMap;
      }

      if (typeof Headers !== "undefined" && data instanceof Headers) {
        const sanitizedHeaders: Record<string, unknown> = {};
        for (const [k, v] of data.entries()) {
          const keyStr = redactString(String(k));
          setSafeProperty(
            sanitizedHeaders,
            keyStr,
            sanitizeValue(keyStr, v, visited, depth + 1, options)
          );
        }
        return sanitizedHeaders;
      }

      if (typeof URLSearchParams !== "undefined" && data instanceof URLSearchParams) {
        const sanitizedParams: Record<string, unknown> = {};
        for (const [k, v] of data.entries()) {
          const keyStr = redactString(String(k));
          const safeVal = sanitizeValue(keyStr, v, visited, depth + 1, options);
          if (Object.prototype.hasOwnProperty.call(sanitizedParams, keyStr)) {
            if (isSensitiveKey(keyStr)) {
              setSafeProperty(sanitizedParams, keyStr, REDACTED);
            } else {
              const existing = sanitizedParams[keyStr];
              setSafeProperty(
                sanitizedParams,
                keyStr,
                Array.isArray(existing) ? [...existing, safeVal] : [existing, safeVal]
              );
            }
          } else {
            setSafeProperty(sanitizedParams, keyStr, safeVal);
          }
        }
        return sanitizedParams;
      }

      const keys = safeObjectKeys(data);
      if (keys === null) {
        return UNREADABLE;
      }

      const sanitizedObj: Record<string, unknown> = {};
      for (const k of keys) {
        setSafeProperty(
          sanitizedObj,
          k,
          sanitizeOwnProperty(data, k, visited, depth + 1, options)
        );
      }

      return sanitizedObj;
    } finally {
      visited.delete(data);
    }
  } catch {
    return UNREADABLE;
  }
};

/**
 * Recursively sanitizes any log payload (strings, nested objects, arrays, Maps, Sets,
 * Headers, URLSearchParams, and Error instances) to redact credentials, secrets, API keys,
 * and JWT/Authorization headers while defending against hostile getters and Proxy traps.
 */
export const sanitize = (
  data: unknown,
  visited = new WeakSet<object>(),
  options: SanitizeOptions = {}
): unknown => {
  return sanitizeInternal(data, visited, 0, options);
};

export interface SafeRequestMetadata {
  method?: string;
  path?: string;
}

export interface SafeErrorMetadata {
  name: string;
  message: string;
  code?: string | number;
  statusCode?: number;
  type?: string;
  method?: string;
  path?: string;
  cause?: {
    name: string;
    message: string;
  };
  stack?: string;
}

/**
 * Extracts strictly allowlisted, sanitized error metadata for global error logging.
 * Deliberately excludes raw request objects, request headers, request bodies,
 * query strings, SDK transport/config objects, and guards against hostile getters/Proxies.
 */
export const extractSafeErrorMetadata = (
  err: unknown,
  reqMeta?: SafeRequestMetadata,
  options: { includeStack?: boolean } = {}
): SafeErrorMetadata => {
  const errObj =
    typeof err === "object" && err !== null ? (err as Record<string, unknown>) : null;

  const nameProp = safeReadProperty(err, "name");
  const rawName = !nameProp.ok
    ? UNREADABLE
    : typeof nameProp.value === "string"
      ? nameProp.value
      : typeof err;

  const messageProp = safeReadProperty(err, "message");
  const rawMessage = !messageProp.ok
    ? UNREADABLE
    : typeof err === "string"
      ? err
      : typeof messageProp.value === "string"
        ? messageProp.value
        : "Unknown error";

  const safeMeta: SafeErrorMetadata = {
    name: redactString(rawName || "Error"),
    message: redactString(rawMessage || "Unknown error"),
  };

  const codeProp = safeReadProperty(errObj, "code");
  if (!codeProp.ok) {
    safeMeta.code = UNREADABLE;
  } else if (typeof codeProp.value === "string" || typeof codeProp.value === "number") {
    safeMeta.code =
      typeof codeProp.value === "string" ? redactString(codeProp.value) : codeProp.value;
  }

  const statusCodeProp = safeReadProperty(errObj, "statusCode");
  const statusProp = statusCodeProp.ok && statusCodeProp.value !== undefined
    ? statusCodeProp
    : safeReadProperty(errObj, "status");
  if (
    statusProp.ok &&
    typeof statusProp.value === "number" &&
    Number.isFinite(statusProp.value)
  ) {
    safeMeta.statusCode = statusProp.value;
  }

  const typeProp = safeReadProperty(errObj, "type");
  if (!typeProp.ok) {
    safeMeta.type = UNREADABLE;
  } else if (typeof typeProp.value === "string" && typeProp.value) {
    safeMeta.type = redactString(typeProp.value);
  }

  const methodProp = safeReadProperty(reqMeta, "method");
  if (methodProp.ok && typeof methodProp.value === "string" && methodProp.value) {
    safeMeta.method = methodProp.value;
  }

  const pathProp = safeReadProperty(reqMeta, "path");
  if (pathProp.ok && typeof pathProp.value === "string" && pathProp.value) {
    safeMeta.path = redactString(pathProp.value);
  }

  const causeProp = safeReadProperty(errObj, "cause");
  if (!causeProp.ok) {
    safeMeta.cause = {
      name: "Error",
      message: UNREADABLE,
    };
  } else if (causeProp.exists && causeProp.value !== undefined) {
    const causeVal = causeProp.value;
    const causeNameProp = safeReadProperty(causeVal, "name");
    const causeMsgProp = safeReadProperty(causeVal, "message");

    safeMeta.cause = {
      name: !causeNameProp.ok
        ? UNREADABLE
        : redactString(
            typeof causeNameProp.value === "string"
              ? causeNameProp.value
              : typeof causeVal
          ),
      message: !causeMsgProp.ok
        ? UNREADABLE
        : redactString(
            typeof causeVal === "string"
              ? causeVal
              : typeof causeMsgProp.value === "string"
                ? causeMsgProp.value
                : "Unknown cause"
          ),
    };
  }

  if (options.includeStack) {
    const stackProp = safeReadProperty(errObj, "stack");
    if (!stackProp.ok) {
      safeMeta.stack = UNREADABLE;
    } else if (typeof stackProp.value === "string") {
      safeMeta.stack = redactString(stackProp.value);
    }
  }

  return safeMeta;
};
