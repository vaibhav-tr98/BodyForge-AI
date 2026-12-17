export const CATALOG_ACTIVITY_TYPES = [
  "cardio",
  "mobility",
  "conditioning",
] as const;

export type CatalogActivityType = (typeof CATALOG_ACTIVITY_TYPES)[number];

export const TRACKING_PROFILES = [
  "continuous_cardio",
  "interval_cardio",
  "timed_mobility",
  "round_based_conditioning",
] as const;

export type TrackingProfile = (typeof TRACKING_PROFILES)[number];

export const SUPPORTED_ACTIVITY_METRICS = [
  "duration",
  "distance",
  "steps",
  "pace",
  "speed",
  "cadence",
  "elevation",
  "intervals",
  "rounds",
  "work_duration",
  "rest_duration",
  "heart_rate",
  "perceived_exertion",
] as const;

export type SupportedActivityMetric = (typeof SUPPORTED_ACTIVITY_METRICS)[number];

export const ACTIVITY_INPUT_MODES = ["manual", "device_optional"] as const;

export type ActivityInputMode = (typeof ACTIVITY_INPUT_MODES)[number];

export const ACTIVITY_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface ActivityDefinitionSeedInput {
  slug: string;
  name: string;
  description: string;
  activityType: CatalogActivityType;
  category?: string;
  isActive: boolean;
  trackingProfile: TrackingProfile;
  supportedMetrics: SupportedActivityMetric[];
  inputMode: ActivityInputMode;
}

export const ACTIVITY_CATALOG_DEFINITIONS: ReadonlyArray<ActivityDefinitionSeedInput> = [
  // Cardio (12)
  {
    slug: "walking",
    name: "Walking",
    description:
      "Steady-state walking outdoors or indoors for aerobic conditioning, daily movement, and low-impact recovery.",
    activityType: "cardio",
    category: "low_impact",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: ["duration", "distance", "steps", "pace"],
    inputMode: "device_optional",
  },
  {
    slug: "outdoor-running",
    name: "Outdoor Running",
    description:
      "Continuous outdoor running focused on aerobic endurance, pacing, and distance progression.",
    activityType: "cardio",
    category: "running",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: ["duration", "distance", "pace", "speed", "cadence"],
    inputMode: "device_optional",
  },
  {
    slug: "treadmill-running",
    name: "Treadmill Running",
    description:
      "Indoor treadmill running at controlled belt speed and incline for structured aerobic sessions.",
    activityType: "cardio",
    category: "running",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: [
      "duration",
      "distance",
      "pace",
      "speed",
      "elevation",
      "heart_rate",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
  {
    slug: "sprint-intervals",
    name: "Sprint Intervals",
    description:
      "Alternating high-intensity sprint bouts and timed recovery intervals to build anaerobic capacity and speed.",
    activityType: "cardio",
    category: "intervals",
    isActive: true,
    trackingProfile: "interval_cardio",
    supportedMetrics: ["duration", "intervals", "work_duration", "rest_duration"],
    inputMode: "manual",
  },
  {
    slug: "outdoor-cycling",
    name: "Outdoor Cycling",
    description:
      "Road, gravel, or trail cycling across varying terrain to develop cardiovascular endurance and lower-body stamina.",
    activityType: "cardio",
    category: "cycling",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: [
      "duration",
      "distance",
      "speed",
      "cadence",
      "elevation",
      "heart_rate",
    ],
    inputMode: "device_optional",
  },
  {
    slug: "stationary-cycling",
    name: "Stationary Cycling",
    description:
      "Indoor upright or spin cycling with controllable cadence and resistance for steady or tempo aerobic work.",
    activityType: "cardio",
    category: "cycling",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: [
      "duration",
      "distance",
      "speed",
      "cadence",
      "heart_rate",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
  {
    slug: "swimming",
    name: "Swimming",
    description:
      "Pool or open-water lap swimming providing low-impact full-body cardiovascular conditioning.",
    activityType: "cardio",
    category: "aquatic",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: [
      "duration",
      "distance",
      "pace",
      "heart_rate",
      "perceived_exertion",
    ],
    inputMode: "device_optional",
  },
  {
    slug: "jump-rope",
    name: "Jump Rope",
    description:
      "Rhythmic rope skipping performed in continuous or interval bouts for footwork, coordination, and aerobic conditioning.",
    activityType: "cardio",
    category: "intervals",
    isActive: true,
    trackingProfile: "interval_cardio",
    supportedMetrics: [
      "duration",
      "intervals",
      "work_duration",
      "rest_duration",
      "cadence",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
  {
    slug: "rowing",
    name: "Rowing",
    description:
      "Full-body indoor rowing ergometer training combining aerobic endurance with rhythmic posterior-chain work.",
    activityType: "cardio",
    category: "ergometer",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: [
      "duration",
      "distance",
      "pace",
      "cadence",
      "heart_rate",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
  {
    slug: "elliptical",
    name: "Elliptical",
    description:
      "Low-impact gliding cardio machine workout suitable for joint-friendly aerobic base training.",
    activityType: "cardio",
    category: "low_impact",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: [
      "duration",
      "distance",
      "speed",
      "cadence",
      "heart_rate",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
  {
    slug: "hiking",
    name: "Hiking",
    description:
      "Trail and incline walking over natural terrain emphasizing sustained aerobic work and elevation gain.",
    activityType: "cardio",
    category: "outdoor",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: [
      "duration",
      "distance",
      "steps",
      "elevation",
      "pace",
      "perceived_exertion",
    ],
    inputMode: "device_optional",
  },
  {
    slug: "stair-climbing",
    name: "Stair Climbing",
    description:
      "Sustained stairmill or flight climbing targeting lower-body stamina and aerobic threshold.",
    activityType: "cardio",
    category: "stairs",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: [
      "duration",
      "steps",
      "elevation",
      "cadence",
      "heart_rate",
      "perceived_exertion",
    ],
    inputMode: "device_optional",
  },

  // Mobility (3)
  {
    slug: "dynamic-warm-up",
    name: "Dynamic Warm-up",
    description:
      "Active full-body range-of-motion drills performed before training to prepare joints and elevate tissue temperature.",
    activityType: "mobility",
    category: "warm_up",
    isActive: true,
    trackingProfile: "timed_mobility",
    supportedMetrics: ["duration", "perceived_exertion"],
    inputMode: "manual",
  },
  {
    slug: "static-stretching",
    name: "Static Stretching",
    description:
      "Sustained passive stretches held across target muscle groups to support flexibility and post-session cool-down.",
    activityType: "mobility",
    category: "flexibility",
    isActive: true,
    trackingProfile: "timed_mobility",
    supportedMetrics: ["duration", "perceived_exertion"],
    inputMode: "manual",
  },
  {
    slug: "mobility-flow",
    name: "Mobility Flow",
    description:
      "Guided multi-joint mobility sequences linking controlled articular rotations and movement transitions.",
    activityType: "mobility",
    category: "joint_mobility",
    isActive: true,
    trackingProfile: "timed_mobility",
    supportedMetrics: ["duration", "rounds", "perceived_exertion"],
    inputMode: "manual",
  },

  // Conditioning (3)
  {
    slug: "hiit",
    name: "HIIT",
    description:
      "High-intensity interval training alternating near-maximal effort rounds with brief recovery windows.",
    activityType: "conditioning",
    category: "metabolic",
    isActive: true,
    trackingProfile: "round_based_conditioning",
    supportedMetrics: [
      "duration",
      "rounds",
      "intervals",
      "work_duration",
      "rest_duration",
      "heart_rate",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
  {
    slug: "circuit-training",
    name: "Circuit Training",
    description:
      "Sequential multi-station conditioning rounds pairing strength-endurance movements with structured rest periods.",
    activityType: "conditioning",
    category: "circuit",
    isActive: true,
    trackingProfile: "round_based_conditioning",
    supportedMetrics: [
      "duration",
      "rounds",
      "work_duration",
      "rest_duration",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
  {
    slug: "plyometric-conditioning",
    name: "Plyometric Conditioning",
    description:
      "Explosive jump, bound, and power conditioning rounds designed to develop elastic force and metabolic output.",
    activityType: "conditioning",
    category: "plyometric",
    isActive: true,
    trackingProfile: "round_based_conditioning",
    supportedMetrics: [
      "duration",
      "rounds",
      "work_duration",
      "rest_duration",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
];
