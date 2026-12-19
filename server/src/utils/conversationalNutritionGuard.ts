import type { NutritionTrackingStatus } from "../models/NutritionDayStatus";
import type { FitnessContext, NutritionDaySummary } from "../types/fitnessContext.types";
import { INCOMPLETE_NUTRITION_NOTICE } from "../types/nutritionAnalysis.types";
import { DateEngine } from "./dateEngine";

export interface TargetNutritionDateResolution {
  relevantDate: string;
  isExplicitDate: boolean;
  timezone: string;
}

export interface EnforceConversationalNutritionParams {
  responseText: string;
  userMessage: string;
  trackingStatus: NutritionTrackingStatus;
  relevantDate: string;
  daySummary?: NutritionDaySummary | null;
}

export interface EnforceConversationalNutritionResult {
  text: string;
  wasModified: boolean;
  guardedIncomplete: boolean;
}

const VALID_TRACKING_STATUSES = new Set<NutritionTrackingStatus>([
  "complete",
  "partial",
  "unknown",
]);

const TRACKED_INTAKE_QUERY_PATTERNS: RegExp[] = [
  /\b(my|i|me|today(?:'s)?|yesterday(?:'s)?|daily|logged|log)\b[^.!?\n]{0,45}\b(calori(?:e|es)|kcal|macro(?:s|nutrients?)?|protein|carb(?:s|ohydrates?)?|fat(?:s)?|nutrition|diet|intake|food|meal(?:s)?|ate|consumed|eating|deficit|surplus|under[- ]?eat(?:ing)?|target(?:s)?)\b/i,
  /\b(calori(?:e|es)|kcal|macro(?:s|nutrients?)?|protein|nutrition|food|meal(?:s)?|diet|intake)\b[^.!?\n]{0,45}\b(today|yesterday|so far|total|logged|log|status|target(?:s)?|goal(?:s)?|deficit|surplus|enough|under[- ]?eat(?:ing)?|assess(?:ed)?|evaluat(?:e|ion)|summary|progress)\b/i,
  /\b(food log|meal log|nutrition log|daily intake|calorie intake|protein intake|macro intake|full[- ]?day intake|under[- ]?eat(?:ing)?|calorie deficit|calorie surplus|tracking status|mark(?:ed)? complete|partial log)\b/i,
  /\b(assess|analy[sz]e|evaluat(?:e|ing)|review|check|rate|critique|summarize|how(?:'s| is| was| are))\b[^.!?\n]{0,45}\b(calori(?:e|es)|kcal|macro(?:s|nutrients?)?|nutrition|diet|intake|food|eating)\b/i,
];

const AMBIGUOUS_DAILY_CHECKIN_PATTERN =
  /\b(how did i do|how am i doing|check[- ]?in|daily summary|review my day|yesterday(?:'s)? summary|how(?:'s| is) today looking|rate my day)\b/i;

const MODEL_DAILY_NUTRITION_EVALUATION_PATTERN =
  /\b(you\s+(?:have\s+)?(?:only\s+)?(?:logged|ate|consumed|had|recorded|hit|reached)\s+(?:so\s+far|around|about|~)?\s*\d+|your\s+(?:logged\s+|current\s+|daily\s+|total\s+)?(?:intake|calories|protein|nutrition)\s+(?:is|was|for|stands\s+at)|kcal\s+logged|calories\s+logged|below\s+(?:your\s+)?(?:estimated\s+)?(?:daily\s+)?(?:calorie|protein|macro)\s+target|calorie\s+deficit|calorie\s+surplus|under[- ]?eat(?:ing)?|starv(?:e|ing|ation)|target_reached|on_track)\b/i;

// Sentences asserting severity/starvation/unsafe metabolic diagnoses or confirmed full-day claims
// are ALWAYS stripped when completeness is not confirmed, even if hedged.
const HARD_UNSAFE_FULL_DAY_PATTERNS: RegExp[] = [
  /\b(severe(?:ly)?|extreme(?:ly)?|dangerously|alarmingly|critically|drastically|seriously)\s+(under[- ]?eat(?:ing)?|low\s+(?:calori(?:e|es)|intake|energy|food)|(?:calori(?:e|es)?\s+)?deficit|undernourished)\b/i,
  /\bstarv(?:e|ing|ation)\b/i,
  /\b(massive|huge|extreme|severe|large)\s+(?:daily\s+)?(?:calori(?:e|es)?\s+)?deficit\b/i,
  /\bcalori(?:e|es)?\s+deficit\s+of\s+(?:more\s+than\s+|over\s+|nearly\s+|about\s+|around\s+|~)?\d+/i,
  /\b(?:cause|lead\s+to|risk\s+of)\s+(?:muscle\s+loss|metabolic\s+slowdown|starvation|malnutrition)\b/i,
  /\bconfirm(?:ed|s)?\s+(?:that\s+)?you\s+(?:only\s+)?(?:ate|consumed|had|hit)\b/i,
  /\b(?:total|full[- ]?day|entire\s+day(?:'s)?|whole\s+day(?:'s)?|confirmed|verified)\s+(?:daily\s+)?(?:calori(?:e|es)|intake|consumption|macro(?:s|nutrients?)?|protein|food)\s+(?:was|is|were|are|at|of|totaled|came\s+to|equals?)\b/i,
];

const CONDITIONAL_UNSAFE_FULL_DAY_PATTERNS: RegExp[] = [
  /\b(?:too\s+few|insufficient|inadequate)\s+(?:daily\s+)?calori(?:e|es)\b/i,
  /\b(?:not\s+eating\s+enough|under[- ]?eat(?:ing)?)\b/i,
  /\byou\s+(?:only\s+)?(?:ate|consumed|had|took\s+in)\s+(?!so\s+far\b)[^.!?\n]{0,45}\b(?:today|yesterday|all\s+day|for\s+the\s+(?:entire\s+|whole\s+|full\s+)?day|in\s+total)\b/i,
  /\b(?:only|just)\s+\d+(?:[.,]\d+)?\s*(?:kcal|calories)(?:\s+(?:were|was|have\s+been))?(?:\s+(?:eaten|consumed|recorded|had))?\s+(?:today|yesterday|all\s+day|for\s+the\s+(?:entire\s+|whole\s+|full\s+)?day)\b/i,
  /\b(?:with|at)\s+(?:only|just)?\s*\d+(?:[.,]\d+)?\s*(?:kcal|calories)\s+(?:eaten|consumed|recorded|had)?\s*(?:today|yesterday|all\s+day|for\s+the\s+(?:entire\s+|whole\s+|full\s+)?day)\b/i,
  /\byou\s+(?:fell\s+short\s+of|missed|failed\s+to\s+(?:hit|meet|reach)|are\s+(?:well\s+)?below)\s+(?:your\s+)?(?:daily\s+)?(?:calori(?:e|es)|protein|macro|maintenance|energy)\s+(?:target|goal|needs|requirements?)\b/i,
  /\byou\s+(?:hit|met|reached|exceeded)\s+(?:your\s+)?(?:full\s+)?daily\s+(?:calori(?:e|es)|protein|macro)\s+(?:target|goal)\b/i,
  /\byou\s+are\s+in\s+a\s+\d+\s*(?:kcal|calorie)\s+(?:deficit|surplus)\b/i,
];

const SAFE_INCOMPLETENESS_CAVEAT_PATTERN =
  /\b(?:cannot\s+(?:accurately\s+)?(?:assess|determine|evaluate|judge|confirm|conclude|assume|tell)|can't\s+(?:accurately\s+)?(?:assess|determine|evaluate|judge|confirm|conclude|assume|tell)|do\s+not\s+treat|don't\s+treat|incomplete|unconfirmed|partial\s+log)\b/i;

export function normalizeTrackingStatus(status?: string | null): NutritionTrackingStatus {
  if (status && VALID_TRACKING_STATUSES.has(status as NutritionTrackingStatus)) {
    return status as NutritionTrackingStatus;
  }
  return "unknown";
}

export function resolveTargetNutritionDate(
  userMessage: string,
  fitnessContext: FitnessContext,
  now: Date = new Date()
): TargetNutritionDateResolution {
  const timezone = DateEngine.getValidTimezone(fitnessContext.profile?.timezone);
  const todayDate =
    fitnessContext.nutrition?.todayDate || DateEngine.getCurrentDateInTimezone(now, timezone);

  const isoMatch = userMessage.match(/\b(\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]))\b/);
  if (isoMatch) {
    return {
      relevantDate: isoMatch[1],
      isExplicitDate: true,
      timezone,
    };
  }

  if (/\byesterday\b/i.test(userMessage)) {
    return {
      relevantDate: DateEngine.getPreviousCalendarDay(todayDate),
      isExplicitDate: true,
      timezone,
    };
  }

  return {
    relevantDate: todayDate,
    isExplicitDate: false,
    timezone,
  };
}

export function doesUserQueryEvaluateLoggedNutrition(userMessage: string): boolean {
  return TRACKED_INTAKE_QUERY_PATTERNS.some((pattern) => pattern.test(userMessage));
}

export function shouldBufferIncompleteNutritionStream(
  userMessage: string,
  trackingStatus: NutritionTrackingStatus
): boolean {
  if (trackingStatus === "complete") {
    return false;
  }
  return (
    doesUserQueryEvaluateLoggedNutrition(userMessage) ||
    AMBIGUOUS_DAILY_CHECKIN_PATTERN.test(userMessage)
  );
}

export function doesResponseEvaluateDailyNutrition(responseText: string): boolean {
  if (isUnsafeFullDayClaim(responseText)) {
    return true;
  }
  return MODEL_DAILY_NUTRITION_EVALUATION_PATTERN.test(responseText);
}

export function isUnsafeFullDayClaim(sentence: string): boolean {
  if (HARD_UNSAFE_FULL_DAY_PATTERNS.some((pattern) => pattern.test(sentence))) {
    return true;
  }
  if (SAFE_INCOMPLETENESS_CAVEAT_PATTERN.test(sentence)) {
    return false;
  }
  return CONDITIONAL_UNSAFE_FULL_DAY_PATTERNS.some((pattern) => pattern.test(sentence));
}

/**
 * Split a single line into sentences without breaking decimal numbers (e.g. 20.5)
 * or common abbreviations (e.g., i.e., approx.).
 */
function splitLineIntoSentences(line: string): string[] {
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch !== "." && ch !== "!" && ch !== "?") {
      continue;
    }

    const next = line[i + 1];
    if (next !== undefined && !/\s/.test(next)) {
      continue;
    }

    if (ch === ".") {
      const prev = i > 0 ? line[i - 1] : "";
      if (/\d/.test(prev) && next !== undefined && /\d/.test(next)) {
        continue;
      }
      const prefix = line.slice(Math.max(0, i - 6), i + 1).toLowerCase();
      if (prefix.endsWith("e.g.") || prefix.endsWith("i.e.") || prefix.endsWith("approx.")) {
        continue;
      }
    }

    let end = i + 1;
    while (end < line.length && /\s/.test(line[end])) {
      end += 1;
    }
    const fragment = line.slice(start, end).trim();
    if (fragment) {
      sentences.push(fragment);
    }
    start = end;
    i = end - 1;
  }

  const tail = line.slice(start).trim();
  if (tail) {
    sentences.push(tail);
  }
  return sentences;
}

function sanitizeIncompleteNutritionResponse(rawText: string): string {
  const withoutNotice = rawText.split(INCOMPLETE_NUTRITION_NOTICE).join(" ").trim();
  if (!withoutNotice) {
    return "";
  }

  const lines = withoutNotice.split(/\r?\n/);
  const cleanedLines: string[] = [];

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) {
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== "") {
        cleanedLines.push("");
      }
      continue;
    }

    const bulletMatch = line.match(/^(\s*(?:[-*+]|\d+\.)\s+)(.*)$/);
    const prefix = bulletMatch ? bulletMatch[1] : "";
    const content = bulletMatch ? bulletMatch[2] : trimmedLine;

    const sentences = splitLineIntoSentences(content);
    const keptSentences = sentences.filter((sentence) => !isUnsafeFullDayClaim(sentence));

    if (keptSentences.length > 0) {
      cleanedLines.push(`${prefix}${keptSentences.join(" ")}`);
    }
  }

  while (cleanedLines.length > 0 && cleanedLines[0] === "") {
    cleanedLines.shift();
  }
  while (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] === "") {
    cleanedLines.pop();
  }

  return cleanedLines.join("\n").trim();
}

function buildStateQualificationNote(
  trackingStatus: Exclude<NutritionTrackingStatus, "complete">,
  relevantDate: string
): string {
  if (trackingStatus === "partial") {
    return `Tracking status for ${relevantDate} is marked partial (still logging), so recorded totals reflect only the entries logged so far rather than full-day consumption—mark the day complete once all food is logged.`;
  }
  return `Logging completeness for ${relevantDate} is currently unconfirmed (not marked complete yet), so recorded entries cannot be treated as verified full-day consumption—confirm when your log is complete to evaluate daily totals.`;
}

function buildGroundedPartialFallback(
  relevantDate: string,
  daySummary?: NutritionDaySummary | null
): string {
  if (daySummary && daySummary.entryCount > 0) {
    return `Recorded entries for ${relevantDate} currently show an estimated ${Math.round(daySummary.calories)} kcal and ${Math.round(daySummary.protein)}g protein across ${daySummary.entryCount} ${daySummary.entryCount === 1 ? "entry" : "entries"} so far. I can still help evaluate those individual meals or suggest what to eat next, and I can assess full-day intake once you mark the day complete.`;
  }
  return `No confirmed full-day intake is available for ${relevantDate}. Feel free to ask about individual meals, meal ideas, or training—and mark the day complete after logging all meals for a full-day intake assessment.`;
}

export function enforceConversationalNutritionCompleteness({
  responseText,
  userMessage,
  trackingStatus,
  relevantDate,
  daySummary,
}: EnforceConversationalNutritionParams): EnforceConversationalNutritionResult {
  const isNutritionEvaluation =
    doesUserQueryEvaluateLoggedNutrition(userMessage) ||
    doesResponseEvaluateDailyNutrition(responseText);

  if (!isNutritionEvaluation) {
    return {
      text: responseText,
      wasModified: false,
      guardedIncomplete: false,
    };
  }

  if (trackingStatus === "complete") {
    const mentionsEstimateUncertainty = /\b(?:estimat(?:e|ed|es|ing)|approximate(?:ly)?)\b/i.test(
      responseText
    );
    if (mentionsEstimateUncertainty) {
      return {
        text: responseText,
        wasModified: false,
        guardedIncomplete: false,
      };
    }

    const withEstimateNote = `${responseText.trimEnd()}\n\nNote: Logged food calories/macros and profile-based daily targets are estimates.`;
    return {
      text: withEstimateNote,
      wasModified: true,
      guardedIncomplete: false,
    };
  }

  const stateNote = buildStateQualificationNote(trackingStatus, relevantDate);
  const header = `${INCOMPLETE_NUTRITION_NOTICE} ${stateNote}`;
  const sanitizedBody = sanitizeIncompleteNutritionResponse(responseText);
  const bodyToAppend =
    sanitizedBody.length > 0 ? sanitizedBody : buildGroundedPartialFallback(relevantDate, daySummary);

  const guardedText = `${header}\n\n${bodyToAppend}`;

  return {
    text: guardedText,
    wasModified: guardedText !== responseText,
    guardedIncomplete: true,
  };
}
