import { sanitize } from "../logSanitizer";

const collectStrings = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === "string") {
    out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, out);
    }
    return out;
  }
  if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectStrings(v, out);
    }
  }
  return out;
};

const assertNoSecretFragment = (sanitized: unknown, forbiddenFragments: string[]): void => {
  const strings = collectStrings(sanitized);
  const serialized = JSON.stringify(sanitized);
  for (const fragment of forbiddenFragments) {
    if (fragment !== "\\") {
      expect(serialized).not.toContain(fragment);
    }
    for (const s of strings) {
      expect(s).not.toContain(fragment);
    }
  }
};

describe("logSanitizer deterministic quoted key-value redaction", () => {
  describe("Exact-output tests for closing-quote detection and escape handling", () => {
    it("1. redacts quoted value when closing quote is the final character", () => {
      const input = '"password":"Secret123"';
      const expected = '"password":"[REDACTED]"';
      const actual = sanitize(input);

      expect(actual).toBe(expected);
      assertNoSecretFragment(actual, ["Secret123", "Secret"]);
    });

    it("2. redacts quoted value followed by closing brace '}'", () => {
      const input = '{"password":"Secret123"}';
      const expected = '{"password":"[REDACTED]"}';
      const actual = sanitize(input);

      expect(actual).toBe(expected);
      assertNoSecretFragment(actual, ["Secret123", "Secret"]);
    });

    it("3. redacts quoted secret while preserving following non-secret JSON property", () => {
      const input = '{"password":"Secret123","user":"bob"}';
      const expected = '{"password":"[REDACTED]","user":"bob"}';
      const actual = sanitize(input);

      expect(actual).toBe(expected);
      assertNoSecretFragment(actual, ["Secret123", "Secret"]);
    });

    it("4. redacts unterminated quoted password value without leaking remainder", () => {
      const input = '{"password":"unterminated';
      const expected = '{"password":"[REDACTED]';
      const actual = sanitize(input);

      expect(actual).toBe(expected);
      assertNoSecretFragment(actual, ["unterminated"]);
    });

    it("5a. redacts value containing escaped backslash + escaped quote followed by real closing quote", () => {
      const input = '{"password":"abc\\\\\\"def"}';
      const expected = '{"password":"[REDACTED]"}';
      const actual = sanitize(input);

      expect(actual).toBe(expected);
      assertNoSecretFragment(actual, ["abc", "def", 'abc\\"def']);
    });

    it("5b. redacts value containing escaped quote followed by real closing quote", () => {
      const input = '{"password":"abc\\"def"}';
      const expected = '{"password":"[REDACTED]"}';
      const actual = sanitize(input);

      expect(actual).toBe(expected);
      assertNoSecretFragment(actual, ["abc", "def", 'abc"def']);
    });

    it("redacts values with escaped backslashes and trailing backslash edge cases", () => {
      const twoSlashes = '{"password":"abc\\\\def"}';
      expect(sanitize(twoSlashes)).toBe('{"password":"[REDACTED]"}');
      assertNoSecretFragment(sanitize(twoSlashes), ["abc", "def", "\\"]);

      const fourSlashes = '{"password":"abc\\\\\\\\def"}';
      expect(sanitize(fourSlashes)).toBe('{"password":"[REDACTED]"}');
      assertNoSecretFragment(sanitize(fourSlashes), ["abc", "def", "\\"]);

      const trailingEscapedSlash = '{"password":"abc\\\\"}';
      expect(sanitize(trailingEscapedSlash)).toBe('{"password":"[REDACTED]"}');
      assertNoSecretFragment(sanitize(trailingEscapedSlash), ["abc", "\\"]);

      const trailingLoneSlash = '{"password":"abc\\';
      expect(sanitize(trailingLoneSlash)).toBe('{"password":"[REDACTED]');
      assertNoSecretFragment(sanitize(trailingLoneSlash), ["abc", "\\"]);
    });
  });

  describe("Multiple JSON properties, nested structures, and structured logs", () => {
    it("redacts password following username", () => {
      const input = '{"username":"vaibhav","password":"Secret123"}';
      const actual = sanitize(input);
      expect(actual).toBe('{"username":"vaibhav","password":"[REDACTED]"}');
      assertNoSecretFragment(actual, ["Secret123"]);
    });

    it("redacts refreshToken following email", () => {
      const input = '{"name":"A","email":"a@example.com","refreshToken":"Secret456"}';
      const actual = sanitize(input);
      expect(actual).toBe(
        '{"name":"A","email":"a@example.com","refreshToken":"[REDACTED]"}'
      );
      assertNoSecretFragment(actual, ["Secret456"]);
    });

    it("redacts multiple secrets in one JSON object", () => {
      const input = '{"password":"Secret123","token":"Secret456"}';
      const actual = sanitize(input);
      expect(actual).toBe('{"password":"[REDACTED]","token":"[REDACTED]"}');
      assertNoSecretFragment(actual, ["Secret123", "Secret456"]);
    });

    it("redacts secrets in nested JSON strings and nested objects", () => {
      const nestedJson = '{"nested":{"password":"Secret123"}}';
      const actualJson = sanitize(nestedJson);
      expect(actualJson).toBe('{"nested":{"password":"[REDACTED]"}}');
      assertNoSecretFragment(actualJson, ["Secret123"]);

      const nestedObj = {
        user: "vaibhav",
        nested: {
          password: "Secret123",
          rawLog: '{"refreshToken":"Secret456","status":"ok"}',
        },
      };
      const actualObj = sanitize(nestedObj) as Record<string, unknown>;
      expect(actualObj).toEqual({
        user: "vaibhav",
        nested: {
          password: "[REDACTED]",
          rawLog: '{"refreshToken":"[REDACTED]","status":"ok"}',
        },
      });
      assertNoSecretFragment(actualObj, ["Secret123", "Secret456"]);
    });

    it("handles structured log text with quoted and unquoted keys and case-insensitive matching", () => {
      expect(sanitize('event=login password="Secret123"')).toBe(
        'event=login password="[REDACTED]"'
      );
      expect(sanitize("event=login password='Secret123' user=vaibhav")).toBe(
        "event=login password='[REDACTED]' user=vaibhav"
      );
      expect(sanitize('{password:"Secret123", user:"bob"}')).toBe(
        '{password:"[REDACTED]", user:"bob"}'
      );
      expect(
        sanitize(
          '{"PASSWORD":"Secret123","RefreshToken":"Secret456","X-GOOG-API-KEY":"Secret789"}'
        )
      ).toBe(
        '{"PASSWORD":"[REDACTED]","RefreshToken":"[REDACTED]","X-GOOG-API-KEY":"[REDACTED]"}'
      );
      assertNoSecretFragment(
        sanitize('event=login password="Secret123" REFRESH_TOKEN="Secret456"'),
        ["Secret123", "Secret456"]
      );
    });
  });

  describe("Key boundaries, false-positive prevention, compound keys, and unquoted redaction", () => {
    it("does not match notpassword or non-secret suffix fields while consistently redacting compound password keys", () => {
      const jsonInput =
        '{"notpassword":"KeepMe1","passwordHint":"KeepMe2","my_password":"Secret456","password":"Secret123"}';
      expect(sanitize(jsonInput)).toBe(
        '{"notpassword":"KeepMe1","passwordHint":"KeepMe2","my_password":"[REDACTED]","password":"[REDACTED]"}'
      );

      const logInput =
        'event=login notpassword="KeepMe1" passwordHint="KeepMe2" my_password="SecretA" my-password="SecretB" password="Secret123"';
      expect(sanitize(logInput)).toBe(
        'event=login notpassword="KeepMe1" passwordHint="KeepMe2" my_password="[REDACTED]" my-password="[REDACTED]" password="[REDACTED]"'
      );

      const unquotedBoundaryInput =
        "notpassword=KeepMe1 passwordHint=KeepMe2 tokenCount=450 maxOutputTokens=1024";
      expect(sanitize(unquotedBoundaryInput)).toBe(
        "notpassword=KeepMe1 passwordHint=KeepMe2 tokenCount=450 maxOutputTokens=1024"
      );

      assertNoSecretFragment(sanitize(logInput), ["Secret123", "SecretA", "SecretB"]);
    });

    it("redacts compound sensitive keys consistently in serialized JSON and inline strings (F4)", () => {
      const jsonInput =
        '{"userPassword":"S1","adminSecret":"S2","serviceApiKey":"S3","customAccessToken":"S4","mongoUrl":"S5","mongodbUrl":"S6","redisUrl":"S7","jwtToken":"S8","resetToken":"S9","verificationToken":"S10","cloudinaryKey":"S11","geminiKey":"S12","tokenCount":42,"publicKey":"pub-1"}';
      const expectedJson =
        '{"userPassword":"[REDACTED]","adminSecret":"[REDACTED]","serviceApiKey":"[REDACTED]","customAccessToken":"[REDACTED]","mongoUrl":"[REDACTED]","mongodbUrl":"[REDACTED]","redisUrl":"[REDACTED]","jwtToken":"[REDACTED]","resetToken":"[REDACTED]","verificationToken":"[REDACTED]","cloudinaryKey":"[REDACTED]","geminiKey":"[REDACTED]","tokenCount":42,"publicKey":"pub-1"}';
      const actualJson = sanitize(jsonInput);
      expect(actualJson).toBe(expectedJson);
      expect(sanitize(actualJson)).toBe(expectedJson);

      const inlineInput =
        "userPassword=S1; adminSecret=S2; serviceApiKey=S3; customAccessToken=S4; mongoUrl=S5; mongodbUrl=S6; redisUrl=S7; jwtToken=S8; resetToken=S9; verificationToken=S10; cloudinaryKey=S11; geminiKey=S12; tokenCount=42; key=cache-1";
      const expectedInline =
        "userPassword=[REDACTED]; adminSecret=[REDACTED]; serviceApiKey=[REDACTED]; customAccessToken=[REDACTED]; mongoUrl=[REDACTED]; mongodbUrl=[REDACTED]; redisUrl=[REDACTED]; jwtToken=[REDACTED]; resetToken=[REDACTED]; verificationToken=[REDACTED]; cloudinaryKey=[REDACTED]; geminiKey=[REDACTED]; tokenCount=42; key=cache-1";
      expect(sanitize(inlineInput)).toBe(expectedInline);
      expect(sanitize(sanitize(inlineInput))).toBe(expectedInline);

      assertNoSecretFragment(actualJson, [
        "S1",
        "S2",
        "S3",
        "S4",
        "S5",
        "S6",
        "S7",
        "S8",
        "S9",
        "S10",
        "S11",
        "S12",
      ]);
    });

    it("redacts lowercase concatenated compound secret keys while preserving safe telemetry and boundary identifiers (F4)", () => {
      const objOut = sanitize({
        userpassword: "SECRET1",
        admintoken: "SECRET2",
        serviceapikey: "SECRET3",
        adminsecret: "SECRET4",
        customaccesstoken: "SECRET5",
        notpassword: "KeepBoundary1",
        passwordHint: "KeepHint1",
        tokenCount: 128,
        maxOutputTokens: 2048,
        publicKey: "pub-keep-1",
        pageToken: "cursor-next-2",
        key: "cache-keep-1",
      });
      expect(objOut).toEqual({
        userpassword: "[REDACTED]",
        admintoken: "[REDACTED]",
        serviceapikey: "[REDACTED]",
        adminsecret: "[REDACTED]",
        customaccesstoken: "[REDACTED]",
        notpassword: "KeepBoundary1",
        passwordHint: "KeepHint1",
        tokenCount: 128,
        maxOutputTokens: 2048,
        publicKey: "pub-keep-1",
        pageToken: "cursor-next-2",
        key: "cache-keep-1",
      });

      const lowerJson =
        '{"userpassword":"SECRET1","admintoken":"SECRET2","serviceapikey":"SECRET3","notpassword":"KeepBoundary1","passwordHint":"KeepHint1","tokenCount":128,"maxOutputTokens":2048,"publicKey":"pub-keep-1"}';
      const expectedLowerJson =
        '{"userpassword":"[REDACTED]","admintoken":"[REDACTED]","serviceapikey":"[REDACTED]","notpassword":"KeepBoundary1","passwordHint":"KeepHint1","tokenCount":128,"maxOutputTokens":2048,"publicKey":"pub-keep-1"}';
      expect(sanitize(lowerJson)).toBe(expectedLowerJson);
      expect(sanitize(sanitize(lowerJson))).toBe(expectedLowerJson);

      const lowerInline =
        "userpassword=SECRET1; admintoken=SECRET2; serviceapikey=SECRET3; notpassword=KeepBoundary1; passwordHint=KeepHint1; tokenCount=128; maxOutputTokens=2048; publicKey=pub-keep-1";
      const expectedLowerInline =
        "userpassword=[REDACTED]; admintoken=[REDACTED]; serviceapikey=[REDACTED]; notpassword=KeepBoundary1; passwordHint=KeepHint1; tokenCount=128; maxOutputTokens=2048; publicKey=pub-keep-1";
      expect(sanitize(lowerInline)).toBe(expectedLowerInline);
      expect(sanitize(sanitize(lowerInline))).toBe(expectedLowerInline);

      const lowerQuery =
        "See https://example.com/auth?userpassword=SECRET1&admintoken=SECRET2&serviceapikey=SECRET3&notpassword=KeepBoundary1&tokenCount=128#done then retry";
      const expectedLowerQuery =
        "See https://example.com/auth?userpassword=[REDACTED]&admintoken=[REDACTED]&serviceapikey=[REDACTED]&notpassword=KeepBoundary1&tokenCount=128#done then retry";
      expect(sanitize(lowerQuery)).toBe(expectedLowerQuery);
      expect(sanitize(sanitize(lowerQuery))).toBe(expectedLowerQuery);

      assertNoSecretFragment(objOut, ["SECRET1", "SECRET2", "SECRET3", "SECRET4", "SECRET5"]);
    });

    it("preserves existing unquoted secret redaction and unrelated diagnostics", () => {
      expect(sanitize("username=vaibhav&password=Secret123")).toBe(
        "username=vaibhav&password=[REDACTED]"
      );
      expect(sanitize("password=Secret123")).toBe("password=[REDACTED]");
      expect(
        sanitize({
          key: "cache-key-123",
          tokenCount: 450,
          maxOutputTokens: 1024,
          payload: '{"password":"Secret123","latencyMs":12}',
        })
      ).toEqual({
        key: "cache-key-123",
        tokenCount: 450,
        maxOutputTokens: 1024,
        payload: '{"password":"[REDACTED]","latencyMs":12}',
      });
    });
  });
});
