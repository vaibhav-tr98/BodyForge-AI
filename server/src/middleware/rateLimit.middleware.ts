import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';

// Standardized response message
const rateLimitMessage = {
  success: false,
  message: 'Too many requests',
  code: 'ERR_RATE_LIMITED'
};

// Helper to get authenticated user ID or normalized IPv4/IPv6 client IP
const keyGenerator = (req: Request) => {
  if (req.authenticatedUserId) {
    return `user:${req.authenticatedUserId}`;
  }
  return req.ip ? `ip:${ipKeyGenerator(req.ip)}` : 'ip:unknown';
};

// Skip OPTIONS requests
const skip = (req: Request) => req.method === 'OPTIONS';

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.rateLimitApiMax,
  skip,
  keyGenerator,
  message: rateLimitMessage
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.rateLimitAuthMax,
  skip,
  // Auth endpoints shouldn't have authenticatedUserId yet, but if they do it uses it. Fallback is IP.
  keyGenerator,
  message: {
    ...rateLimitMessage,
    message: 'Too many auth attempts'
  }
});

export const readLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120, // Generous read limit
  skip,
  keyGenerator,
  message: rateLimitMessage
});

export const mutationLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // Moderate mutation limit
  skip,
  keyGenerator,
  message: rateLimitMessage
});

export const analyticsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.rateLimitAnalyticsMax,
  skip,
  keyGenerator,
  message: {
    ...rateLimitMessage,
    message: 'Too many analytics requests'
  }
});

export const conversationGenerateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.rateLimitConversationMax,
  skip,
  keyGenerator,
  message: {
    ...rateLimitMessage,
    message: 'Too many AI chat requests. Please wait before sending more messages.'
  }
});

export const coachingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  skip,
  keyGenerator,
  message: {
    ...rateLimitMessage,
    message: 'Coaching limit reached'
  }
});

export const nutritionNlpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  skip,
  keyGenerator,
  message: {
    ...rateLimitMessage,
    message: 'Nutrition parsing limit reached'
  }
});

export const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skip,
  keyGenerator,
  message: {
    ...rateLimitMessage,
    message: 'Upload limit reached. Please wait before uploading more images.'
  }
});

export const apiMethodLimiter = (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET') {
    return readLimiter(req, res, next);
  } else {
    return mutationLimiter(req, res, next);
  }
};
