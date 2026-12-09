import { redactString, sanitize } from "../logSanitizer";

const assertIdempotent = (input: string, expected: string): void => {
  const pass1 = sanitize(input);
  const pass2 = sanitize(pass1);
  const pass3 = sanitize(pass2);

  expect(pass1).toBe(expected);
  expect(pass2).toBe(pass1);
  expect(pass3).toBe(pass1);
  expect(redactString(input)).toBe(expected);
  expect(redactString(redactString(redactString(input)))).toBe(expected);
};

describe("logSanitizer deterministic Cookie and Set-Cookie redaction (H1)", () => {
  it("1. redacts multiple semicolon-separated Cookie values", () => {
    const input = "Cookie: sid=abc123; csrf=REAL_SECRET; session=ANOTHER_SECRET";
    const expected =
      "Cookie: sid=[REDACTED]; csrf=[REDACTED]; session=[REDACTED]";
    assertIdempotent(input, expected);
    expect(expected).not.toContain("abc123");
    expect(expected).not.toContain("REAL_SECRET");
    expect(expected).not.toContain("ANOTHER_SECRET");
  });

  it("2. handles lowercase and uppercase header names case-insensitively", () => {
    assertIdempotent(
      "cookie: sid=abc123; csrf=REAL_SECRET",
      "cookie: sid=[REDACTED]; csrf=[REDACTED]"
    );
    assertIdempotent(
      "COOKIE: sid=abc123; csrf=REAL_SECRET",
      "COOKIE: sid=[REDACTED]; csrf=[REDACTED]"
    );
    assertIdempotent(
      "set-cookie: session=REAL_SECRET; HttpOnly",
      "set-cookie: session=[REDACTED]; HttpOnly"
    );
    assertIdempotent(
      "SET-COOKIE: session=REAL_SECRET; Secure",
      "SET-COOKIE: session=[REDACTED]; Secure"
    );
  });

  it("3. redacts multiple Set-Cookie lines independently", () => {
    const input =
      "Set-Cookie: a=SECRET_1; Path=/\nSet-Cookie: b=SECRET_2; HttpOnly; SameSite=None; Secure";
    const expected =
      "Set-Cookie: a=[REDACTED]; Path=/\nSet-Cookie: b=[REDACTED]; HttpOnly; SameSite=None; Secure";
    assertIdempotent(input, expected);
  });

  it("4. preserves all recognized safe Set-Cookie attributes case-insensitively and redacts unexpected attributes", () => {
    const input =
      "Set-Cookie: session=REAL_SECRET; path=/api; domain=example.com; max-age=3600; httponly; secure; samesite=Lax; priority=High; partitioned; customSecret=LEAK_ME; RAW_FLAG_SECRET";
    const expected =
      "Set-Cookie: session=[REDACTED]; path=/api; domain=example.com; max-age=3600; httponly; secure; samesite=Lax; priority=High; partitioned; customSecret=[REDACTED]; [REDACTED]";
    assertIdempotent(input, expected);
  });

  it("5. preserves legitimate comma inside Set-Cookie Expires date attribute", () => {
    const input =
      "Set-Cookie: session=REAL_SECRET; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/; HttpOnly";
    const expected =
      "Set-Cookie: session=[REDACTED]; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/; HttpOnly";
    assertIdempotent(input, expected);
  });

  it("6. redacts comma-folded Set-Cookie headers while preserving Expires commas", () => {
    assertIdempotent(
      "Set-Cookie: a=SECRET_1; Path=/, b=SECRET_2; HttpOnly",
      "Set-Cookie: a=[REDACTED]; Path=/, b=[REDACTED]; HttpOnly"
    );
    assertIdempotent(
      "Set-Cookie: a=SECRET_1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, b=SECRET_2; Expires=Thu, 22 Oct 2026 07:28:00 GMT; HttpOnly",
      "Set-Cookie: a=[REDACTED]; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, b=[REDACTED]; Expires=Thu, 22 Oct 2026 07:28:00 GMT; HttpOnly"
    );
  });

  it("7. preserves LF and CRLF line endings across combined headers and unrelated headers", () => {
    assertIdempotent(
      "Cookie: sid=abc123; csrf=REAL_SECRET\nSet-Cookie: session=ANOTHER_SECRET; HttpOnly",
      "Cookie: sid=[REDACTED]; csrf=[REDACTED]\nSet-Cookie: session=[REDACTED]; HttpOnly"
    );
    assertIdempotent(
      "Cookie: sid=abc123; csrf=REAL_SECRET\r\nSet-Cookie: session=ANOTHER_SECRET; HttpOnly\r\nX-Request-Id: req-123",
      "Cookie: sid=[REDACTED]; csrf=[REDACTED]\r\nSet-Cookie: session=[REDACTED]; HttpOnly\r\nX-Request-Id: req-123"
    );
  });

  it("8. redacts serialized JSON headers and raw headers embedded in non-sensitive JSON strings without corrupting JSON", () => {
    assertIdempotent(
      '{"headers":{"cookie":"sid=abc123; csrf=REAL_SECRET","set-cookie":"session=ANOTHER_SECRET; HttpOnly"}}',
      '{"headers":{"cookie":"[REDACTED]","set-cookie":"[REDACTED]"}}'
    );
    assertIdempotent(
      '{"rawHeader":"Cookie: sid=abc123; csrf=REAL_SECRET","status":401}',
      '{"rawHeader":"Cookie: sid=[REDACTED]; csrf=[REDACTED]","status":401}'
    );
    assertIdempotent(
      '{"rawHeader":"Set-Cookie: session=ANOTHER_SECRET; Path=/; HttpOnly","status":200}',
      '{"rawHeader":"Set-Cookie: session=[REDACTED]; Path=/; HttpOnly","status":200}'
    );
  });

  it("9. redacts raw cookie headers nested under non-sensitive object keys", () => {
    const input = {
      headers: {
        cookie: "sid=abc123; csrf=REAL_SECRET",
        "set-cookie": ["a=SECRET_1; HttpOnly", "b=SECRET_2; Secure"],
        "x-raw-header": "Cookie: sid=abc123; csrf=REAL_SECRET",
      },
      detail: {
        msg: "Set-Cookie: session=ANOTHER_SECRET; Path=/",
        requestId: "req-99",
      },
    };

    const pass1 = sanitize(input);
    const pass2 = sanitize(pass1);
    const pass3 = sanitize(pass2);

    expect(pass1).toEqual({
      headers: {
        cookie: "[REDACTED]",
        "set-cookie": "[REDACTED]",
        "x-raw-header": "Cookie: sid=[REDACTED]; csrf=[REDACTED]",
      },
      detail: {
        msg: "Set-Cookie: session=[REDACTED]; Path=/",
        requestId: "req-99",
      },
    });
    expect(pass2).toEqual(pass1);
    expect(pass3).toEqual(pass1);
  });

  it("10. redacts cookie and Set-Cookie headers inside Error.message and Error.stack", () => {
    const err = new Error(
      "Request failed: Cookie: sid=abc123; csrf=REAL_SECRET | Set-Cookie: session=ANOTHER_SECRET; HttpOnly"
    );
    const sanitized = sanitize(err, new WeakSet(), { includeStack: true }) as {
      name: string;
      message: string;
      stack: string;
    };

    expect(sanitized.name).toBe("Error");
    expect(sanitized.message).toBe(
      "Request failed: Cookie: sid=[REDACTED]; csrf=[REDACTED] | Set-Cookie: session=[REDACTED]; HttpOnly"
    );
    expect(sanitized.stack).toContain(
      "Error: Request failed: Cookie: sid=[REDACTED]; csrf=[REDACTED] | Set-Cookie: session=[REDACTED]; HttpOnly"
    );
    expect(sanitized.stack).not.toContain("abc123");
    expect(sanitized.stack).not.toContain("REAL_SECRET");
    expect(sanitized.stack).not.toContain("ANOTHER_SECRET");
  });

  it("11. supports empty cookie values safely", () => {
    assertIdempotent(
      "Cookie: sid=; csrf=REAL_SECRET; empty=",
      "Cookie: sid=[REDACTED]; csrf=[REDACTED]; empty=[REDACTED]"
    );
    assertIdempotent(
      "Set-Cookie: session=; Path=/; HttpOnly",
      "Set-Cookie: session=[REDACTED]; Path=/; HttpOnly"
    );
  });

  it("12. supports cookie names with hyphens and underscores", () => {
    assertIdempotent(
      "Cookie: __Host-csrf_token=REAL_SECRET; xsrf-token=ANOTHER_SECRET",
      "Cookie: __Host-csrf_token=[REDACTED]; xsrf-token=[REDACTED]"
    );
  });

  it("13. preserves multiple spaces and tabs around separators", () => {
    assertIdempotent(
      "Cookie:   sid = abc123 ;   csrf = REAL_SECRET",
      "Cookie:   sid = [REDACTED] ;   csrf = [REDACTED]"
    );
    assertIdempotent(
      "Cookie:\tsid=abc123;\tcsrf=REAL_SECRET",
      "Cookie:\tsid=[REDACTED];\tcsrf=[REDACTED]"
    );
  });

  it("14. redacts repeated cookie names", () => {
    assertIdempotent(
      "Cookie: sid=SECRET_1; sid=SECRET_2; sid=SECRET_3",
      "Cookie: sid=[REDACTED]; sid=[REDACTED]; sid=[REDACTED]"
    );
  });

  it("15. handles malformed segments and trailing semicolons without leaking credentials", () => {
    assertIdempotent(
      "Cookie: malformed_pair; ; csrf=REAL_SECRET;",
      "Cookie: [REDACTED]; ; csrf=[REDACTED];"
    );
    assertIdempotent("Cookie: raw_opaque_secret", "Cookie: [REDACTED]");
  });

  it("16. redacts quoted cookie values containing semicolons without leaking contents", () => {
    assertIdempotent(
      'Cookie: sid="abc123;embedded=secret"; csrf=REAL_SECRET',
      "Cookie: sid=[REDACTED]; csrf=[REDACTED]"
    );
  });

  it("17. redacts unterminated quoted cookie values conservatively without exposing remainder", () => {
    assertIdempotent(
      'Cookie: sid="abc123; csrf=REAL_SECRET',
      "Cookie: sid=[REDACTED]"
    );
  });

  it("18-19. keeps already-redacted headers exact and idempotent across 3 consecutive passes", () => {
    assertIdempotent(
      "Cookie: sid=[REDACTED]; csrf=[REDACTED]",
      "Cookie: sid=[REDACTED]; csrf=[REDACTED]"
    );
    assertIdempotent("Cookie: [REDACTED]", "Cookie: [REDACTED]");
    assertIdempotent(
      "Cookie: [REDACTED]; csrf=REAL_SECRET",
      "Cookie: [REDACTED]; csrf=[REDACTED]"
    );
    assertIdempotent(
      "Set-Cookie: session=[REDACTED]; Path=/; HttpOnly",
      "Set-Cookie: session=[REDACTED]; Path=/; HttpOnly"
    );
    assertIdempotent("Set-Cookie: session=[REDACTED]; Path=/", "Set-Cookie: session=[REDACTED]; Path=/");
  });

  it("20. preserves Authorization Bearer and Basic idempotency and separator whitespace", () => {
    assertIdempotent(
      "Authorization: Bearer [REDACTED]",
      "Authorization: Bearer [REDACTED]"
    );
    assertIdempotent(
      "Authorization: Basic [REDACTED]",
      "Authorization: Basic [REDACTED]"
    );
    assertIdempotent(
      "Authorization:   Bearer [REDACTED]",
      "Authorization:   Bearer [REDACTED]"
    );
    assertIdempotent(
      "Authorization: ApiKey custom-secret-key",
      "Authorization: [REDACTED]"
    );
    assertIdempotent("password: [REDACTED]", "password: [REDACTED]");
    assertIdempotent("password=Secret123", "password=[REDACTED]");
  });

  it("21. does not treat ordinary prose containing cookie, cookie policy, or cookieJar as headers", () => {
    assertIdempotent(
      "Please accept cookie policy before continuing; cookieJar=safe",
      "Please accept cookie policy before continuing; cookieJar=safe"
    );
    assertIdempotent(
      "Note about cookie: please enable cookies in your browser",
      "Note about cookie: please enable cookies in your browser"
    );
    assertIdempotent(
      "Missing cookie header in request",
      "Missing cookie header in request"
    );
  });

  it("D1. redacts trailing cookie pairs when the first value is quoted", () => {
    const basic = 'Cookie: "RAW_SECRET"; csrf=REAL_SECRET';
    assertIdempotent(basic, 'Cookie: "[REDACTED]"; csrf=[REDACTED]');
    expect(sanitize(basic)).not.toContain("RAW_SECRET");
    expect(sanitize(basic)).not.toContain("REAL_SECRET");

    const withSemicolon = 'Cookie: "RAW;SECRET"; csrf=REAL_SECRET';
    assertIdempotent(withSemicolon, 'Cookie: "[REDACTED]"; csrf=[REDACTED]');
    expect(sanitize(withSemicolon)).not.toContain("RAW;SECRET");
    expect(sanitize(withSemicolon)).not.toContain("REAL_SECRET");

    const setCookieQuoted = 'Set-Cookie: "RAW_SECRET"; Path=/; HttpOnly';
    assertIdempotent(setCookieQuoted, 'Set-Cookie: "[REDACTED]"; Path=/; HttpOnly');
    expect(sanitize(setCookieQuoted)).not.toContain("RAW_SECRET");

    // Standalone quoted key=value still preserves subsequent non-secret fields
    assertIdempotent(
      'event=login cookie="Secret123" user=bob',
      'event=login cookie="[REDACTED]" user=bob'
    );
  });

  it("D2. preserves subsequent cookie pairs after mid-value quotes and stops at true enclosing prose/JSON quotes", () => {
    const midComma = 'Cookie: sid=abc", csrf=REAL_SECRET';
    assertIdempotent(midComma, "Cookie: sid=[REDACTED], csrf=[REDACTED]");
    expect(sanitize(midComma)).not.toContain("abc");
    expect(sanitize(midComma)).not.toContain("REAL_SECRET");

    const midCommaAndSemi =
      'Cookie: sid=abc", csrf=REAL_SECRET; session=ANOTHER_SECRET';
    assertIdempotent(
      midCommaAndSemi,
      "Cookie: sid=[REDACTED], csrf=[REDACTED]; session=[REDACTED]"
    );
    expect(sanitize(midCommaAndSemi)).not.toContain("abc");
    expect(sanitize(midCommaAndSemi)).not.toContain("REAL_SECRET");
    expect(sanitize(midCommaAndSemi)).not.toContain("ANOTHER_SECRET");

    const withTrailingLine =
      'Cookie: sid=abc", csrf=REAL_SECRET; session=ANOTHER_SECRET\nX-Request-Id: trace-9';
    assertIdempotent(
      withTrailingLine,
      "Cookie: sid=[REDACTED], csrf=[REDACTED]; session=[REDACTED]\nX-Request-Id: trace-9"
    );

    const nestedInput = {
      context: {
        raw1: midComma,
        raw2: midCommaAndSemi,
        note: "keep-me",
      },
    };
    const nestedOut = sanitize(nestedInput);
    expect(nestedOut).toEqual({
      context: {
        raw1: "Cookie: sid=[REDACTED], csrf=[REDACTED]",
        raw2: "Cookie: sid=[REDACTED], csrf=[REDACTED]; session=[REDACTED]",
        note: "keep-me",
      },
    });
    expect(sanitize(nestedOut)).toEqual(nestedOut);

    const err = new Error(`Upstream failure | ${midCommaAndSemi}`);
    const errOut = sanitize(err, new WeakSet(), { includeStack: true }) as {
      message: string;
      stack: string;
    };
    expect(errOut.message).toBe(
      "Upstream failure | Cookie: sid=[REDACTED], csrf=[REDACTED]; session=[REDACTED]"
    );
    expect(errOut.stack).toContain(errOut.message);
    expect(errOut.stack).not.toContain("REAL_SECRET");
    expect(errOut.stack).not.toContain("ANOTHER_SECRET");

    const midBrace = 'Cookie: sid=abc"} ; csrf=REAL_SECRET';
    assertIdempotent(midBrace, "Cookie: sid=[REDACTED] ; csrf=[REDACTED]");
    expect(sanitize(midBrace)).not.toContain("abc");
    expect(sanitize(midBrace)).not.toContain("REAL_SECRET");

    const proseQuoted = 'Log said "Set-Cookie: a=SECRET; HttpOnly" and continued';
    assertIdempotent(
      proseQuoted,
      'Log said "Set-Cookie: a=[REDACTED]; HttpOnly" and continued'
    );
    expect(sanitize(proseQuoted)).not.toContain("SECRET");

    const singleQuotedProse = "Log said 'Set-Cookie: a=SECRET; HttpOnly' and continued";
    assertIdempotent(
      singleQuotedProse,
      "Log said 'Set-Cookie: a=[REDACTED]; HttpOnly' and continued"
    );
    expect(sanitize(singleQuotedProse)).not.toContain("SECRET");
  });

  it("D3. avoids false-positive over-redaction in ordinary prose containing later equals signs", () => {
    const proseInput =
      "Please accept cookie: click accept. Also cookieJar=safe and my_cookie: ok";
    assertIdempotent(proseInput, proseInput);

    // Mid-sentence prose immediately followed by a valid cookie pair is still redacted
    const embeddedRealCookie =
      "Request failed while reading cookie: sid=abc123; csrf=REAL_SECRET";
    assertIdempotent(
      embeddedRealCookie,
      "Request failed while reading cookie: sid=[REDACTED]; csrf=[REDACTED]"
    );
    expect(sanitize(embeddedRealCookie)).not.toContain("abc123");
    expect(sanitize(embeddedRealCookie)).not.toContain("REAL_SECRET");
  });

  it("D4. recognizes JSON-escaped cookie-value quotes without splitting at internal semicolons", () => {
    const jsonEscaped = JSON.stringify({
      raw: 'Cookie: sid="abc;def"; csrf=REAL_SECRET',
      ok: true,
    });
    const expectedJson =
      '{"raw":"Cookie: sid=[REDACTED]; csrf=[REDACTED]","ok":true}';
    assertIdempotent(jsonEscaped, expectedJson);
    expect(sanitize(jsonEscaped)).not.toContain("abc");
    expect(sanitize(jsonEscaped)).not.toContain("def");
    expect(sanitize(jsonEscaped)).not.toContain("REAL_SECRET");

    const jsonEscapedUnterminated = JSON.stringify({
      raw: 'Cookie: sid="unterminated; csrf=REAL_SECRET',
      ok: true,
    });
    assertIdempotent(
      jsonEscapedUnterminated,
      '{"raw":"Cookie: sid=[REDACTED]","ok":true}'
    );
    expect(sanitize(jsonEscapedUnterminated)).not.toContain("unterminated");
    expect(sanitize(jsonEscapedUnterminated)).not.toContain("REAL_SECRET");
  });

  it("F3. redacts comma-separated cookie pairs following a quoted first value", () => {
    const quotedFirstComma = 'Cookie: "RAW_SECRET", csrf=REAL_SECRET';
    assertIdempotent(quotedFirstComma, 'Cookie: "[REDACTED]", csrf=[REDACTED]');
    expect(sanitize(quotedFirstComma)).not.toContain("RAW_SECRET");
    expect(sanitize(quotedFirstComma)).not.toContain("REAL_SECRET");

    const quotedFirstCommaAndSemi =
      'Cookie: "RAW_SECRET", csrf=REAL_SECRET; session=ANOTHER_SECRET';
    assertIdempotent(
      quotedFirstCommaAndSemi,
      'Cookie: "[REDACTED]", csrf=[REDACTED]; session=[REDACTED]'
    );

    // Inline quoted kv with trailing non-secret comma field must preserve unrelated field
    assertIdempotent(
      'event=login cookie="Secret123", user=bob',
      'event=login cookie="[REDACTED]", user=bob'
    );
  });

  it("F8. preserves recognized safe Set-Cookie attributes in malformed comma-separated headers while staying fail-closed", () => {
    const malformedSafeAttr =
      'Set-Cookie: session=abc", Path=/; CustomSecret=S1';
    assertIdempotent(
      malformedSafeAttr,
      "Set-Cookie: session=[REDACTED], Path=/; CustomSecret=[REDACTED]"
    );
    expect(sanitize(malformedSafeAttr)).not.toContain("abc");
    expect(sanitize(malformedSafeAttr)).not.toContain("S1");

    const malformedUnknownAttr =
      'Set-Cookie: session=abc", UnknownToken=S2; HttpOnly';
    assertIdempotent(
      malformedUnknownAttr,
      "Set-Cookie: session=[REDACTED], UnknownToken=[REDACTED]; HttpOnly"
    );
    expect(sanitize(malformedUnknownAttr)).not.toContain("abc");
    expect(sanitize(malformedUnknownAttr)).not.toContain("S2");

    // Primary cookie named "path" at position 0 must still be redacted
    assertIdempotent(
      "Set-Cookie: path=SECRET_COOKIE_VAL; HttpOnly",
      "Set-Cookie: path=[REDACTED]; HttpOnly"
    );
  });
});
