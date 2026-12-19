import { z } from 'zod';

export const LIFECYCLE_STAGES = [
  'Understand',
  'Plan',
  'Build',
  'Deploy',
  'Operate',
  'Respond',
] as const;

const lifecycleStageSchema = z.enum(LIFECYCLE_STAGES);

const verifiedOfferingSchema = z
  .object({
    name: z.string().min(1),
    kind: z.enum(['product', 'service']),
    description: z.string().min(1),
    officialUrl: z.string().url(),
    stages: z.array(lifecycleStageSchema),
    crossCutting: z.boolean(),
    contextOpsFeature: z.string().min(1).optional(),
    verified: z.literal(true),
  })
  .strict();

const unverifiedOfferingSchema = z
  .object({
    name: z.string().min(1),
    officialUrl: z.string().url(),
    verified: z.literal(false),
  })
  .strict();

const stageGroupSchema = z
  .object({
    stage: lifecycleStageSchema,
    items: z.array(verifiedOfferingSchema),
  })
  .strict();

export const ecosystemSchema = z
  .object({
    disclaimer: z.string().min(1),
    stages: z.array(lifecycleStageSchema),
    verifiedOfferings: z.array(verifiedOfferingSchema),
    byStage: z.array(stageGroupSchema),
    crossCutting: z.array(verifiedOfferingSchema),
    moreFromFrigga: z.array(unverifiedOfferingSchema),
  })
  .strict();

export type EcosystemData = z.infer<typeof ecosystemSchema>;

// Strictly limited to verified facts from PROJECT.md section 11.2.
// Do NOT add descriptions or claims for unverified names.
const VERIFIED_OFFERINGS = [
  {
    name: 'CodeZero (Code0)',
    kind: 'product' as const,
    description:
      'AI workspace inside VS Code that gives coding agents multi-repository context (code graph, feature mapping, plan-first execution).',
    officialUrl: 'https://www.frigga.cloud/codezero',
    stages: ['Understand', 'Plan', 'Build'] as const,
    crossCutting: false,
    contextOpsFeature: 'Dependency graph + impact view',
    verified: true as const,
  },
  {
    name: 'Vörr AI',
    kind: 'product' as const,
    description:
      'Gives AI assistants live engineering context from cloud, repositories, deployments and observability.',
    officialUrl: 'https://www.frigga.cloud/',
    stages: [] as const,
    crossCutting: true,
    contextOpsFeature: 'Correlated timeline linking deploys to incidents',
    verified: true as const,
  },
  {
    name: 'Shankh',
    kind: 'product' as const,
    description:
      'Incident management and alerting (dedupe, routing, escalation, on-call, dashboards, status pages).',
    officialUrl: 'https://www.frigga.cloud/',
    stages: ['Operate', 'Respond'] as const,
    crossCutting: false,
    contextOpsFeature: 'Alert pipeline, incidents, escalation, public status',
    verified: true as const,
  },
  {
    name: 'Managed DevOps',
    kind: 'service' as const,
    description: 'Embedded cloud architects/SREs for startups (service, not a product).',
    officialUrl: 'https://www.frigga.cloud/about',
    stages: [] as const,
    crossCutting: true,
    verified: true as const,
  },
];

const MORE_FROM_FRIGGA = [
  { name: 'Juno', officialUrl: 'https://www.frigga.cloud/', verified: false as const },
  { name: 'Drasil', officialUrl: 'https://www.frigga.cloud/', verified: false as const },
  { name: 'Dvarpala', officialUrl: 'https://www.frigga.cloud/', verified: false as const },
  { name: 'Runes', officialUrl: 'https://www.frigga.cloud/', verified: false as const },
  { name: 'Brokk', officialUrl: 'https://www.frigga.cloud/', verified: false as const },
];

export const ECOSYSTEM_DATA: EcosystemData = ecosystemSchema.parse({
  disclaimer:
    'Unofficial candidate project built for the Frigga Cloud Software Developer Intern practical challenge. Not affiliated with or endorsed by Frigga Cloud.',
  stages: [...LIFECYCLE_STAGES],
  verifiedOfferings: VERIFIED_OFFERINGS.map((item) => ({
    ...item,
    stages: [...item.stages],
  })),
  byStage: LIFECYCLE_STAGES.map((stage) => ({
    stage,
    items: VERIFIED_OFFERINGS.filter((item) =>
      (item.stages as readonly string[]).includes(stage),
    ).map((item) => ({
      ...item,
      stages: [...item.stages],
    })),
  })),
  crossCutting: VERIFIED_OFFERINGS.filter((item) => item.crossCutting).map((item) => ({
    ...item,
    stages: [...item.stages],
  })),
  moreFromFrigga: MORE_FROM_FRIGGA,
});
