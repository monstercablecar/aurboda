import * as fs from 'node:fs'
import * as yaml from 'yaml'
import { z } from 'zod'
/** Generates the OpenAPI 3.1 specification from the Zod schemas: pnpm generate:openapi */
import { createDocument } from 'zod-openapi'

import { adhdPaths } from './adhd-paths.ts'
import { integrationPaths } from './integration-paths.ts'
import { journalPaths } from './journal-paths.ts'
import { nativeTaskPaths } from './native-tasks-paths.ts'
import { peoplePaths } from './people-paths.ts'
import { isAllowedWhenReadOnly } from './read-only.ts'
import { resourcesPaths } from './resources-paths.ts'
import {
  adminResetPasswordBodySchema,
  changeAccountPasswordBodySchema,
  passwordStatusResponseSchema,
  passwordChangeResponseSchema,
} from './schemas/account-password.ts'
import {
  recoveryCompleteBodySchema,
  recoveryCompleteResponseSchema,
  recoveryRequestBodySchema,
  recoveryRequestResponseSchema,
  verifyEmailBodySchema,
} from './schemas/account-recovery.ts'
import {
  activitiesResponseSchema,
  runningActivitiesResponseSchema,
  startActivityBodySchema,
  stopActivityBodySchema,
  addActivityResponseSchema,
  updateActivityResponseSchema,
  activityConflictErrorSchema,
} from './schemas/activities.ts'
import {
  activityTypeCatalogQuerySchema,
  activityTypeCatalogResponseSchema,
} from './schemas/activity-type-catalog.ts'
import {
  connectedGrantsResponseSchema,
  addRelayBodySchema,
  adminTestEmailBodySchema,
  adminTestEmailResponseSchema,
  deleteAccountBodySchema,
  federationDeliveryFailuresResponseSchema,
  loginBodySchema,
  loginResponseSchema,
  relayResponseSchema,
  relaysResponseSchema,
  resendPostUpdatesResponseSchema,
  serverStatusResponseSchema,
} from './schemas/admin.ts'
import { skipAutoshareBodySchema, skipAutoshareResponseSchema } from './schemas/autoshare-rules.ts'
import {
  challengeParticipationsResponseSchema,
  challengePreviewQuerySchema,
  challengePreviewResponseSchema,
  challengeResponseSchema,
  challengesResponseSchema,
  discoverChallengesResponseSchema,
  challengeStandingsResponseSchema,
  updateChallengeBodySchema,
  wellKnownAurbodaSchema,
  wellKnownQuantpubSchema,
} from './schemas/challenges.ts'
import {
  baseResponseSchema,
  baseResponseSchemaMeta,
  iso8601DateTimeSchema,
  metricAggregationSchema,
  metricTypeSchema,
  timeWeightedAveragesNote,
} from './schemas/common.ts'
import { dailySummaryQuerySchema, dailySummaryResponseSchema } from './schemas/daily-summary.ts'
import { dataSourcesOverviewResponseSchema } from './schemas/data-sources-overview.ts'
import {
  exerciseCatalogEntryResponseSchema,
  exerciseCatalogQuerySchema,
  exerciseCatalogSearchResponseSchema,
  exerciseMuscleGroupSchema,
} from './schemas/exercise-catalog.ts'
import { exportDumpLinkResponseSchema, exportDumpQuerySchema } from './schemas/export.ts'
import {
  FEED_IMAGE_MAX_EDGE,
  feedImageResponseSchema,
  feedImagesResponseSchema,
  MAX_FEED_IMAGE_BYTES,
  MAX_FEED_IMAGES_PER_ACCOUNT,
} from './schemas/feed-images.ts'
import {
  addPublicTagBlockBodySchema,
  publicTagBlockResponseSchema,
  publicTagBlocksResponseSchema,
  publicTagHiddenPostResponseSchema,
  publicTagHiddenPostsResponseSchema,
  publicTagPostsQuerySchema,
  publicTagPostsResponseSchema,
} from './schemas/feed.ts'
import {
  goalHistoryQuerySchema,
  goalHistoryResponseSchema,
  goalsProgressResponseSchema,
  goalStreaksResponseSchema,
} from './schemas/goals.ts'
import { homeAssistantEntitiesResponseSchema } from './schemas/home-assistant.ts'
import {
  itemValueIdentityQuerySchema,
  itemValueIdentityResponseSchema,
  setItemValueIdentityBodySchema,
  unmappedItemValuesQuerySchema,
  unmappedItemValuesResponseSchema,
} from './schemas/item-value-identities.ts'
import {
  addNamedLocationBodySchema,
  addNamedLocationResponseSchema,
  detectedLocationsResponseSchema,
  locationsResponseSchema,
  namedLocationsResponseSchema,
  placesSummaryQuerySchema,
  placesSummaryResponseSchema,
  promoteDetectedLocationBodySchema,
  updateNamedLocationBodySchema,
} from './schemas/locations.ts'
import {
  mediaPlayQuerySchema,
  mediaPlayResponseSchema,
  mediaPlaysQuerySchema,
  mediaPlaysResponseSchema,
  topMediaQuerySchema,
  topMediaResponseSchema,
} from './schemas/media.ts'
import { metricCatalogQuerySchema, metricCatalogResponseSchema } from './schemas/metric-catalog.ts'
import {
  addMetricBodySchema,
  addMetricResponseSchema,
  queryMetricsBucketedQuerySchema,
  queryMetricsBucketedResponseSchema,
  queryMetricsResponseSchema,
} from './schemas/metrics.ts'
import {
  muscleGroupHistoryQuerySchema,
  muscleGroupHistoryResponseSchema,
  muscleGroupsQuerySchema,
  muscleGroupsResponseSchema,
} from './schemas/muscle-groups.ts'
import {
  markAllNotificationsReadResponseSchema,
  notificationResponseSchema,
  notificationsQuerySchema,
  notificationsResponseSchema,
  notificationTypesResponseSchema,
  setNotificationPreferenceBodySchema,
  setNotificationPreferenceResponseSchema,
} from './schemas/notifications.ts'
import {
  oauthConnectionsResponseSchema,
  revokeOAuthConnectionBodySchema,
} from './schemas/oauth-connections.ts'
import {
  addOidcProviderBodySchema,
  deleteOidcProviderQuerySchema,
  deleteOidcProviderResponseSchema,
  oidcCallbackQuerySchema,
  oidcExchangeBodySchema,
  oidcLinkCompleteBodySchema,
  oidcLinksResponseSchema,
  oidcLoginResponseSchema,
  oidcProviderResponseSchema,
  oidcProvidersResponseSchema,
  oidcPublicProvidersResponseSchema,
  oidcSignupBodySchema,
  oidcSignupInfoQuerySchema,
  oidcSignupInfoResponseSchema,
  oidcStartBodySchema,
  oidcStartResponseSchema,
  updateOidcProviderBodySchema,
} from './schemas/oidc.ts'
import {
  outboundSyncAckBodySchema,
  outboundSyncAckResponseSchema,
  outboundSyncResponseSchema,
} from './schemas/outbound-sync.ts'
import { periodSummaryResponseSchema } from './schemas/period-summary.ts'
import {
  administrationResponseSchema,
  administrationsResponseSchema,
  assessmentResponseSchema,
  assessmentsResponseSchema,
  confirmRegimenBodySchema,
  confirmRegimenResponseSchema,
  contextEventResponseSchema,
  contextEventsResponseSchema,
  contextEventTypeResponseSchema,
  contextEventTypesResponseSchema,
  correctAssessmentBodySchema,
  correctRegimenConfirmationBodySchema,
  createAdministrationBodySchema,
  createContextEventBodySchema,
  createContextEventTypeBodySchema,
  createQuestionnaireBodySchema,
  createRegimenBodySchema,
  createSubstanceBodySchema,
  createTreatmentSessionBodySchema,
  createTreatmentTypeBodySchema,
  insightsQuerySchema,
  insightsResponseSchema,
  pharmacologyDeleteResponseSchema,
  pharmacologyExportResponseSchema,
  pharmacologyListQuerySchema,
  pharmacologyTimelineQuerySchema,
  pharmacologyTimelineResponseSchema,
  questionnaireResponseSchema,
  questionnairesResponseSchema,
  questionnaireCatalogResponseSchema,
  regimenResponseSchema,
  regimensResponseSchema,
  submitAssessmentBodySchema,
  substanceResponseSchema,
  substancesResponseSchema,
  todayQuerySchema,
  todayResponseSchema,
  treatmentSessionResponseSchema,
  treatmentSessionsResponseSchema,
  treatmentTypeResponseSchema,
  treatmentTypesResponseSchema,
  updateAdministrationBodySchema,
  updateContextEventBodySchema,
  updateContextEventTypeBodySchema,
  updateQuestionnaireBodySchema,
  updateRegimenBodySchema,
  updateSubstanceBodySchema,
  updateTreatmentSessionBodySchema,
  updateTreatmentTypeBodySchema,
} from './schemas/pharmacology.ts'
import {
  accountPlanResponseSchema,
  accountReadOnlyResponseSchema,
  adminUserPlanResponseSchema,
  updateUserPlanBodySchema,
} from './schemas/plans.ts'
import {
  productivityResponseSchema,
  productivityCoverageResponseSchema,
  topAppsQuerySchema,
  topAppsResponseSchema,
} from './schemas/productivity.ts'
import {
  passwordResetRequestBodySchema,
  passwordResetRequestsResponseSchema,
  accountEmailResponseSchema,
  sendEmailVerificationResponseSchema,
  updateAccountEmailBodySchema,
} from './schemas/profile.ts'
import {
  addReminderBodySchema,
  updateReminderBodySchema,
  reminderResponseSchema,
  remindersResponseSchema,
  reminderTestResponseSchema,
} from './schemas/reminders.ts'
import {
  mergeRoutesBodySchema,
  mergeRoutesResponseSchema,
  routeDetailResponseSchema,
  routeMatchResponseSchema,
  routeResponseSchema,
  routesQuerySchema,
  routesResponseSchema,
  updateRouteBodySchema,
} from './schemas/routes.ts'
import {
  createSegmentBodySchema,
  promoteSuggestedSegmentBodySchema,
  segmentDetailResponseSchema,
  segmentMatchResponseSchema,
  segmentResponseSchema,
  segmentsQuerySchema,
  segmentsResponseSchema,
  suggestedSegmentScanResponseSchema,
  suggestedSegmentsResponseSchema,
  updateSegmentBodySchema,
} from './schemas/segments.ts'
import { updateSettingsInputSchema, userSettingsResponseSchema } from './schemas/settings.ts'
import {
  sleepComparisonQuerySchema,
  sleepComparisonResponseSchema,
  latestSleepResponseSchema,
  sleepDebtQuerySchema,
  sleepDebtResponseSchema,
} from './schemas/sleep.ts'
import {
  dailyAggregatesBodySchema,
  healthConnectDeletionsBodySchema,
  healthConnectSyncBodySchema,
  syncOuraBodySchema,
  syncGravlBodySchema,
  syncHomeAssistantBodySchema,
  gravlSyncResponseSchema,
  gravlSyncStatusResponseSchema,
  homeAssistantSyncResponseSchema,
  homeAssistantSyncStatusResponseSchema,
  mediaSyncResponseSchema,
  syncMediaBodySchema,
  syncRescueTimeBodySchema,
  syncResponseSchema,
  syncStatusResponseSchema,
  syncWeatherBodySchema,
  weatherSyncResponseSchema,
  weatherSyncStatusResponseSchema,
} from './schemas/sync.ts'
import { activityTrackResponseSchema, trackBackfillResponseSchema } from './schemas/tracks.ts'
import { treatmentCheckinSettingsSchema } from './schemas/treatment-checkin-plan.ts'
import {
  addTreatmentReflectionSchema,
  treatmentCheckinActionSchema,
  treatmentCheckinEntrySchema,
  treatmentCheckinResponseSchema,
  treatmentCheckinsResponseSchema,
} from './schemas/treatment-checkins.ts'
import { weatherQuerySchema, weatherResponseSchema } from './schemas/weather.ts'
import {
  webauthnAuthOptionsBodySchema,
  webauthnAuthOptionsResponseSchema,
  webauthnAuthVerifyBodySchema,
  webauthnAuthVerifyResponseSchema,
  webauthnCredentialsResponseSchema,
  webauthnRegistrationOptionsResponseSchema,
  webauthnRegistrationVerifyBodySchema,
  webauthnRegistrationVerifyResponseSchema,
  webauthnSignupOptionsBodySchema,
  webauthnSignupOptionsResponseSchema,
  webauthnSignupVerifyBodySchema,
  webauthnSignupVerifyResponseSchema,
  webauthnUpdateCredentialBodySchema,
} from './schemas/webauthn.ts'
import { workDayBodySchema, workDayResponseSchema } from './schemas/work-day.ts'

const errorResponseSchema = z
  .object({
    error: z.string(),
    success: z.boolean().meta({ description: 'Always false for error responses' }),
  })
  .meta({ id: 'ErrorResponse' })

const deleteResponseSchema = z
  .object({
    success: z.boolean(),
  })
  .meta({ id: 'DeleteResponse' })

const pharmacologyIdParams = z.object({ id: z.string().uuid() })
const pharmacologyRequestBody = (schema: z.ZodType) => ({
  content: { 'application/json': { schema } },
})
const pharmacologyResponses = (schema: z.ZodType, created = false) => ({
  [created ? 201 : 200]: {
    content: { 'application/json': { schema } },
    description: 'Successful response',
  },
  400: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Bad request' },
  404: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Not found' },
  409: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Conflict' },
})

const activityTypeNamePathSchema = z.object({
  name: z.string().meta({ description: 'Activity type name, e.g. strength_training' }),
})

const openApiDocument = createDocument({
  components: {
    // Served at the instance root (`/.well-known/aurboda`), outside the `/api`
    // server base, so it has no path entry — the model is registered so federation
    // clients (the Android challenge widget) get a generated type for it.
    schemas: {
      MetricAggregation: metricAggregationSchema,
      AccountReadOnlyResponse: accountReadOnlyResponseSchema,
      WellKnownAurboda: wellKnownAurbodaSchema,
      WellKnownQuantpub: wellKnownQuantpubSchema,
    },
    securitySchemes: {
      bearerAuth: {
        bearerFormat: 'JWT',
        description: 'Bearer token authentication',
        scheme: 'bearer',
        type: 'http',
      },
    },
  },
  info: {
    contact: {
      email: 'fredrik@liljegren.org',
      name: 'Fredrik Liljegren',
    },
    description:
      'REST API for the Aurboda health tracking application. Track health metrics, activities, locations, and productivity data from multiple sources including Android Health Connect, Oura Ring, and RescueTime.',
    license: {
      name: 'AGPL-3.0-or-later',
      url: 'https://www.gnu.org/licenses/agpl-3.0.html',
    },
    title: 'Aurboda Health API',
    version: '1.0.0',
  },
  openapi: '3.1.0',
  paths: {
    ...adhdPaths,
    ...peoplePaths,
    '/work/days': {
      post: {
        summary: 'Atomically save a configured Work day',
        tags: ['Work'],
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: workDayBodySchema } } },
        responses: {
          200: {
            description: 'Saved Work day',
            content: { 'application/json': { schema: workDayResponseSchema } },
          },
          400: { description: 'Invalid Work data' },
          401: { description: 'Unauthorized' },
          404: { description: 'Unknown Work profile' },
          409: { description: 'Conflicting historical or deleted records' },
        },
      },
    },
    ...resourcesPaths,
    ...journalPaths,
    ...integrationPaths,
    ...nativeTaskPaths,
    '/challenges': {
      get: {
        description: 'List the challenges hosted by the authenticated user.',
        responses: {
          200: {
            content: { 'application/json': { schema: challengesResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List my challenges',
        tags: ['Challenges'],
      },
    },
    '/challenges/{id}': {
      put: {
        description:
          'Update a challenge the authenticated user hosts; fields left out stay as they are. Once someone from another instance has joined, the scoring, dates and timezone are locked; the name and visibility can still change.',
        requestBody: { content: { 'application/json': { schema: updateChallengeBodySchema } } },
        requestParams: { path: z.object({ id: z.string().meta({ description: 'Challenge ID' }) }) },
        responses: {
          200: {
            content: { 'application/json': { schema: challengeResponseSchema } },
            description: 'The updated challenge',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Challenge not found',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The scoring, dates or timezone are locked',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Update a hosted challenge',
        tags: ['Challenges'],
      },
    },
    '/challenges/discover': {
      get: {
        description:
          'Open challenges hosted by people the authenticated user follows (on this or any Aurboda instance) that they have not joined: ongoing first, then upcoming; ended challenges are never listed.',
        responses: {
          200: {
            content: { 'application/json': { schema: discoverChallengesResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Discover challenges from people I follow',
        tags: ['Challenges'],
      },
    },
    '/challenges/preview': {
      get: {
        description:
          'What joining a challenge by its URL would join (name, host, window, what it counts), read from its host — this or another instance — without joining.',
        requestParams: { query: challengePreviewQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: challengePreviewResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not a challenge URL',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such challenge on this instance',
          },
          502: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The host could not be read, or this instance cannot score its challenge',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Preview a challenge by URL',
        tags: ['Challenges'],
      },
    },
    '/challenges/participations/mine': {
      get: {
        description: 'List the challenges the authenticated user has joined (possibly on other instances).',
        responses: {
          200: {
            content: { 'application/json': { schema: challengeParticipationsResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List my challenge participations',
        tags: ['Challenges'],
      },
    },
    '/public/tags/{tag}/posts': {
      get: {
        description:
          "A public tag page: public posts carrying `#{tag}`, from this server and others, newest first. Fed by the instance actor following the tag's actor on the tag actor host, plus this server's own public posts with the tag; posts older than the retention are dropped. Only tags the admin configured have a page. No authentication.",
        requestParams: {
          path: z.object({ tag: z.string().meta({ description: 'The hashtag, without `#`' }) }),
          query: publicTagPostsQuerySchema,
        },
        responses: {
          200: {
            content: { 'application/json': { schema: publicTagPostsResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The tag has no public page',
          },
        },
        summary: 'List a public tag page',
        tags: ['Feed'],
      },
    },
    '/public/tags/{tag}.atom': {
      get: {
        description:
          'The Atom feed of a public tag page: its newest posts, each linking to the original. No authentication.',
        requestParams: {
          path: z.object({ tag: z.string().meta({ description: 'The hashtag, without `#`' }) }),
        },
        responses: {
          200: {
            content: { 'application/atom+xml': { schema: z.string() } },
            description: 'Atom feed',
          },
          404: { description: 'The tag has no public page' },
        },
        summary: 'Atom feed of a public tag page',
        tags: ['Feed'],
      },
    },
    '/autoshare-rules/skips': {
      post: {
        description:
          'Stop one activity (and the rest of its merge group) from being auto-shared. It can still be shared by hand.',
        requestBody: { content: { 'application/json': { schema: skipAutoshareBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: skipAutoshareResponseSchema } },
            description: 'The activities that will not be auto-shared',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Activity not found',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The activity is already shared',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Skip auto-sharing an activity',
        tags: ['Feed'],
      },
    },
    '/feed/images': {
      get: {
        description:
          'List the pictures the authenticated user has added to what they write, newest first, with the cap on how many one account may store.',
        responses: {
          200: {
            content: { 'application/json': { schema: feedImagesResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List my pictures',
        tags: ['Feed'],
      },
      post: {
        description: `Store a picture (PNG, JPEG, WebP or GIF, at most ${MAX_FEED_IMAGE_BYTES / 1024 / 1024} MB) and get back its public URL, to embed in markdown as \`![description](url)\`. It is stored as WebP with its longest edge at most ${FEED_IMAGE_MAX_EDGE} px, turned upright, and without its metadata; an animated GIF keeps its first frame. One account may store ${MAX_FEED_IMAGES_PER_ACCOUNT} pictures.`,
        requestBody: {
          content: {
            'multipart/form-data': {
              schema: z.object({
                image: z.string().meta({ description: 'The picture file', format: 'binary' }),
              }),
            },
          },
        },
        responses: {
          201: {
            content: { 'application/json': { schema: feedImageResponseSchema } },
            description: 'The stored picture',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No file uploaded',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The account already stores as many pictures as it may',
          },
          413: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The file is too large',
          },
          415: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not a picture Aurboda can use',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Add a picture',
        tags: ['Feed'],
      },
    },
    '/feed/images/{id}': {
      delete: {
        description:
          'Delete a stored picture. Markdown that embeds its URL shows a broken picture afterwards.',
        requestParams: { path: z.object({ id: z.string().uuid().meta({ description: 'Picture ID' }) }) },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Deleted',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Picture not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Delete a picture',
        tags: ['Feed'],
      },
    },
    '/public/{username}/images/{id}.webp': {
      get: {
        description:
          'A stored picture, as WebP. No authentication: anyone with the link can see it. Cached for a year, since a picture never changes.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Picture ID' }),
            username: z.string().meta({ description: 'Username of the writer' }),
          }),
        },
        responses: {
          200: {
            content: { 'image/webp': { schema: z.string().meta({ format: 'binary' }) } },
            description: 'The picture',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Picture not found',
          },
        },
        summary: 'Get a picture',
        tags: ['Feed'],
      },
    },
    '/public/{username}/{slug}/standings': {
      get: {
        description:
          "Public standings of a challenge hosted at `/u/{username}/{slug}`: each active member's bucketed series and total. No authentication.",
        requestParams: {
          path: z.object({
            slug: z.string().meta({ description: 'Challenge slug' }),
            username: z.string().meta({ description: 'Host username' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: challengeStandingsResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Challenge not found',
          },
        },
        summary: 'Get public challenge standings',
        tags: ['Challenges'],
      },
    },
    '/goals/streaks': {
      get: {
        security: [{ bearerAuth: [] }],
        summary: 'Get goal streaks',
        tags: ['Goals'],
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: goalStreaksResponseSchema } },
          },
        },
      },
    },
    '/activities/running': {
      get: {
        security: [{ bearerAuth: [] }],
        summary: 'List running activities',
        tags: ['Activities'],
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: runningActivitiesResponseSchema } },
          },
        },
      },
    },
    '/activities/start': {
      post: {
        security: [{ bearerAuth: [] }],
        summary: 'Start an activity timer',
        tags: ['Activities'],
        requestBody: { content: { 'application/json': { schema: startActivityBodySchema } } },
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: addActivityResponseSchema } },
          },
          400: {
            description: 'Invalid activity',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          409: {
            description: 'Activity conflict',
            content: { 'application/json': { schema: activityConflictErrorSchema } },
          },
        },
      },
    },
    '/activities/{id}/stop': {
      post: {
        security: [{ bearerAuth: [] }],
        summary: 'Stop an activity timer',
        tags: ['Activities'],
        requestParams: { path: z.object({ id: z.string().uuid() }) },
        requestBody: { content: { 'application/json': { schema: stopActivityBodySchema } } },
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: updateActivityResponseSchema } },
          },
          400: {
            description: 'Invalid activity',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          409: {
            description: 'Activity conflict',
            content: { 'application/json': { schema: activityConflictErrorSchema } },
          },
          404: {
            description: 'Activity not found',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
        },
      },
    },
    '/activities': {
      get: {
        description:
          'Get activities of any type (sleep, exercise and its subtypes, meditation, custom types, ...) for a time range.',
        requestParams: {
          query: z.object({
            end: iso8601DateTimeSchema.meta({ description: 'End date/time' }),
            start: iso8601DateTimeSchema.meta({
              description: 'Start date/time',
            }),
            route_id: z
              .string()
              .uuid()
              .optional()
              .meta({ description: 'Only activities matched to this route' }),
            types: z.string().optional().meta({ description: 'Comma-separated activity types' }),
          }),
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: activitiesResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get activities',
        tags: ['Activities'],
      },
    },
    '/activities/{id}/track': {
      get: {
        description:
          "Get an activity's full-resolution GPS track: points with altitude and seconds since the activity start.",
        requestParams: {
          path: z.object({
            id: z.string().meta({ description: 'Activity ID (a merged:<id> prefix is accepted)' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: activityTrackResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No track for activity',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get activity track',
        tags: ['Activities'],
      },
    },
    '/activity-type-catalog': {
      get: {
        description:
          "List Aurboda's built-in catalogue of activity types for things logged by hand (intake, meals and diet, health, symptoms, recovery, context), each with its fields. `in_use` says whether the user already has a type of that name, `missing_fields` which catalogue fields that type lacks (`POST /activity-types/{name}/catalog-fields` adds them), and `variants` the names that are the type with a field value set (`beer` is `alcohol` with kind beer). A type not in use becomes one of the user's types the first time an activity uses its name, or when `POST /activity-types` is given only its name. `q` matches word prefixes of the name, display name and aliases.",
        requestParams: { query: activityTypeCatalogQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: activityTypeCatalogResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Invalid query',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List built-in activity type catalogue',
        tags: ['Activities'],
      },
    },
    '/exercise-catalog': {
      get: {
        description:
          'Search the built-in catalogue of strength, stretching and plyometric exercises by name (word prefixes of names, aliases and search terms, best matches first), equipment, muscle or category. `name` is an exact name-or-alias lookup (case and punctuation ignored) that returns that exercise or none and ignores `q`.',
        requestParams: { query: exerciseCatalogQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: exerciseCatalogSearchResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Invalid query, e.g. an unknown equipment, muscle or category',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Search exercise catalogue',
        tags: ['Activities'],
      },
    },
    '/exercise-catalog/{key}': {
      get: {
        description:
          'One exercise of the built-in catalogue by its stable key: name, aliases, category, equipment, muscles with recruitment weights, and the same exercise in other datasets.',
        requestParams: {
          path: z.object({
            key: z.string().meta({ description: 'Catalogue key, e.g. dumbbell_bench_press' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: exerciseCatalogEntryResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Exercise not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get exercise catalogue entry',
        tags: ['Activities'],
      },
    },
    '/activity-types/{name}/item-values/identity': {
      delete: {
        description:
          "Remove the user's decision for a logged name of a catalogue-backed item path, so it resolves automatically again.",
        requestParams: { path: activityTypeNamePathSchema, query: itemValueIdentityQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Decision removed',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The field is not a catalogue-backed item field of the activity type',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown activity type, or no decision stored for the name',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Clear item value identity',
        tags: ['Activities'],
      },
      get: {
        description:
          "What catalogue entry a logged name of a catalogue-backed item path (e.g. sets.exercise) stands for: the user's own mapping or dismissal, else an exact match of a catalogue name or alias, else unmapped. Also lists the user's other logged values that resolve to the same entry. The name need not be logged yet.",
        requestParams: { path: activityTypeNamePathSchema, query: itemValueIdentityQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: itemValueIdentityResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The field is not a catalogue-backed item field of the activity type',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown activity type',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get item value identity',
        tags: ['Activities'],
      },
      put: {
        description:
          'Map a logged name of a catalogue-backed item path to a catalogue entry, or dismiss it as not in the catalogue (key null). No activity is rewritten: the identity sits on the name.',
        requestBody: { content: { 'application/json': { schema: setItemValueIdentityBodySchema } } },
        requestParams: { path: activityTypeNamePathSchema },
        responses: {
          200: {
            content: { 'application/json': { schema: itemValueIdentityResponseSchema } },
            description: 'The name as it now resolves',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not a catalogue-backed item field, or an unknown catalogue key',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown activity type',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Set item value identity',
        tags: ['Activities'],
      },
    },
    '/activity-types/{name}/item-values/unmapped': {
      get: {
        description:
          'The logged names of a catalogue-backed item path that match no catalogue entry and that the user has neither mapped nor dismissed, most used first, each with up to three suggested entries.',
        requestParams: { path: activityTypeNamePathSchema, query: unmappedItemValuesQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: unmappedItemValuesResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The field is not a catalogue-backed item field of the activity type',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown activity type',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List unmapped item values',
        tags: ['Activities'],
      },
    },
    '/activity-types/{name}/muscle-groups': {
      get: {
        description:
          "Every muscle group of the exercise catalogue with when it was last trained: the start of the latest session of the type (or its subtypes) in which an exercise of the catalogue-backed item path trained it. For a group's sets over time, chart data takes filter_field=sets.exercise.muscle_group with the group as filter_value.",
        requestParams: { path: activityTypeNamePathSchema, query: muscleGroupsQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: muscleGroupsResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The field is not a catalogue-backed item field of the activity type',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown activity type',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List muscle groups',
        tags: ['Activities'],
      },
    },
    '/activity-types/{name}/muscle-groups/{group}': {
      get: {
        description:
          "One muscle group's history over a period (default the last 90 days): its totals, every exercise logged for the type that trains it, and the sessions that did, newest first. Each set counts by the exercise's recruitment weight for the group (a bench press is 1 set for the chest, 0.5 for the shoulders).",
        requestParams: {
          path: activityTypeNamePathSchema.extend({ group: exerciseMuscleGroupSchema }),
          query: muscleGroupHistoryQuerySchema,
        },
        responses: {
          200: {
            content: { 'application/json': { schema: muscleGroupHistoryResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description:
              'Unknown muscle group, start not before end, or the field is not a catalogue-backed item field of the activity type',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown activity type',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get muscle group history',
        tags: ['Activities'],
      },
    },
    '/routes': {
      get: {
        description:
          'List recognised routes (courses run more than once), with run count and latest run. Optionally only one activity type (and its descendant types); ordered by latest run (default), run count, length or name.',
        requestParams: { query: routesQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: routesResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List routes',
        tags: ['Routes'],
      },
    },
    '/routes/match': {
      post: {
        description:
          'Match every tracked activity without a route: attach it to a covering route of its type, or pair it with another unrouted track to create one.',
        responses: {
          200: {
            content: { 'application/json': { schema: routeMatchResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Match routes',
        tags: ['Routes'],
      },
    },
    '/routes/{id}': {
      delete: {
        description:
          'Delete a route. Its runs stay attached to it and are not matched again; a later run of the same course does not revive it.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Route ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Route not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Delete route',
        tags: ['Routes'],
      },
      get: {
        description:
          'A route with its line and its runs over time: elapsed time, average heart rate and pace per run, newest first.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Route ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: routeDetailResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Route not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get route',
        tags: ['Routes'],
      },
      patch: {
        description: 'Rename a route.',
        requestBody: {
          content: { 'application/json': { schema: updateRouteBodySchema } },
        },
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Route ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: routeResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Route not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Update route',
        tags: ['Routes'],
      },
    },
    '/routes/{id}/merge': {
      post: {
        description: 'Move every run of another route onto this one and delete the other route.',
        requestBody: {
          content: { 'application/json': { schema: mergeRoutesBodySchema } },
        },
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Route ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: mergeRoutesResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Route not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Merge routes',
        tags: ['Routes'],
      },
    },
    '/segments': {
      get: {
        description:
          'List segments with their effort count, best time and latest effort. Optionally only one activity type (and its descendant types); ordered by latest effort (default), effort count, length or name.',
        requestParams: { query: segmentsQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: segmentsResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List segments',
        tags: ['Segments'],
      },
      post: {
        description:
          'Create a segment from part of an activity track (seconds since its start) or of a route (km), then time every tracked activity of its type on it. Refused when shorter than 100 m, outside the track or route, for an activity without a track or a deleted route.',
        requestBody: {
          content: { 'application/json': { schema: createSegmentBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: segmentDetailResponseSchema } },
            description: 'The new segment with its efforts',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The segment cannot be cut as asked',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Create segment',
        tags: ['Segments'],
      },
    },
    '/segments/suggested': {
      get: {
        description:
          'Pending suggested segments: stretches at least three activities of one type pass in the same direction on different routes. Most activities first, then longest.',
        responses: {
          200: {
            content: { 'application/json': { schema: suggestedSegmentsResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List suggested segments',
        tags: ['Segments'],
      },
    },
    '/segments/suggested/scan': {
      post: {
        description:
          'Look through tracked activities not yet looked at for stretches passed often, for up to about 20 seconds. Run again while remaining > 0.',
        responses: {
          200: {
            content: { 'application/json': { schema: suggestedSegmentScanResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Scan for suggested segments',
        tags: ['Segments'],
      },
    },
    '/segments/suggested/{id}/promote': {
      post: {
        description:
          'Add a pending suggestion as a segment, optionally trimmed to start_km–end_km and named; every tracked activity of its type is timed on it. Refused like creating a segment (under 100 m, ends under 50 m apart, outside the line).',
        requestBody: {
          content: { 'application/json': { schema: promoteSuggestedSegmentBodySchema } },
        },
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Suggested segment ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: segmentDetailResponseSchema } },
            description: 'The new segment with its efforts',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The segment cannot be cut as asked',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No pending suggestion with this ID',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Add suggested segment',
        tags: ['Segments'],
      },
    },
    '/segments/suggested/{id}/dismiss': {
      post: {
        description: 'Dismiss a pending suggestion. The stretch is not suggested again.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Suggested segment ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No pending suggestion with this ID',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Dismiss suggested segment',
        tags: ['Segments'],
      },
    },
    '/segments/{id}': {
      delete: {
        description: 'Delete a segment and its efforts.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Segment ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Segment not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Delete segment',
        tags: ['Segments'],
      },
      get: {
        description:
          'A segment with its line, the named locations near its ends, and its efforts, newest first, the best one marked.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Segment ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: segmentDetailResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Segment not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get segment',
        tags: ['Segments'],
      },
      patch: {
        description: 'Rename a segment.',
        requestBody: {
          content: { 'application/json': { schema: updateSegmentBodySchema } },
        },
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Segment ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: segmentResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Segment not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Update segment',
        tags: ['Segments'],
      },
    },
    '/segments/{id}/match': {
      post: {
        description:
          'Time every tracked activity of the segment type on it again, replacing its efforts. New tracks are timed automatically.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Segment ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: segmentMatchResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Segment not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Match segment',
        tags: ['Segments'],
      },
    },
    '/tracks/backfill': {
      post: {
        description:
          'Build missing activity tracks from stored raw records: Garmin activity details at full resolution, Strava polylines as shape-only tracks.',
        responses: {
          200: {
            content: { 'application/json': { schema: trackBackfillResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Backfill activity tracks',
        tags: ['Activities'],
      },
    },

    '/daily-summary': {
      get: {
        description:
          'Get a comprehensive summary of health data for a specific day including heart rate (avg time-weighted per 5-minute bin), steps, sleep, exercise, tags, productivity, and visited places.',
        requestParams: { query: dailySummaryQuerySchema },
        responses: {
          200: {
            content: {
              'application/json': { schema: dailySummaryResponseSchema },
            },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get daily summary',
        tags: ['Summary'],
      },
    },

    '/goals/progress': {
      get: {
        description:
          'Get progress toward all user goals. Returns current value, min/max targets, and how much will be lost when the oldest day exits the rolling window.',
        responses: {
          200: {
            content: {
              'application/json': { schema: goalsProgressResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get goal progress',
        tags: ['Goals'],
      },
    },

    '/goals/{id}/history': {
      get: {
        description:
          "Get a goal's value and on-target status per past day in the user's device timezone (UTC when unset), or per month as counts of on-target days. Every day is judged against the goal's current min/max; today is partial and not counted.",
        requestParams: {
          path: z.object({ id: z.string().meta({ description: 'Goal ID' }) }),
          query: goalHistoryQuerySchema,
        },
        responses: {
          200: {
            content: { 'application/json': { schema: goalHistoryResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Goal not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get goal history',
        tags: ['Goals'],
      },
    },

    '/latest-sleep': {
      get: {
        description:
          'Get the most recent night of sleep that ended within the last 36 hours: timing, sleep score, stage timeline and minutes, resting heart rate and HRV against their 30-day baselines, and Body Battery at bedtime and wake-up. Data is null when no sleep was recorded.',
        responses: {
          200: {
            content: {
              'application/json': { schema: latestSleepResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: "Get last night's sleep",
        tags: ['Summary'],
      },
    },

    '/sleep/comparison': {
      get: {
        summary: 'Compare sleep sources',
        description:
          'Original sleep observations, canonical contribution decisions, normalized stages and uncertainty.',
        requestParams: { query: sleepComparisonQuerySchema },
        responses: {
          200: {
            description: 'Sleep source comparison',
            content: { 'application/json': { schema: sleepComparisonResponseSchema } },
          },
        },
        security: [{ bearerAuth: [] }],
        tags: ['Summary'],
      },
    },
    '/sleep-debt': {
      get: {
        description:
          'Get sleep debt per night over a date range, against the sleep need you set (sleep_need_minutes, default 480). Each night debt = max(0, debt × 0.85 + need − slept), where slept is the total sleep of the nights ending on that date plus half of each nap over 20 minutes; a date with no night recorded only decays the debt. Severity is none, mild, moderate or severe by the ratio of debt to need.',
        requestParams: { query: sleepDebtQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: sleepDebtResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get sleep debt',
        tags: ['Summary'],
      },
    },

    '/locations': {
      get: {
        description: 'Get place visits for a time range.',
        requestParams: {
          query: z.object({
            end: iso8601DateTimeSchema.meta({ description: 'End date/time' }),
            start: iso8601DateTimeSchema.meta({
              description: 'Start date/time',
            }),
          }),
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: locationsResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get place visits',
        tags: ['Locations'],
      },
    },
    '/locations/places-summary': {
      get: {
        description:
          'Visits to named and detected places in a time window: nights at home and away (overnight stays), distinct places, visits and the five most visited places.',
        requestParams: { query: placesSummaryQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: placesSummaryResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Places summary',
        tags: ['Locations'],
      },
    },
    '/locations/detected': {
      get: {
        description:
          'Get frequently visited locations that are not yet named. Detects places where user spent 60+ minutes.',
        requestParams: {
          query: z.object({
            end: iso8601DateTimeSchema.meta({ description: 'End date/time' }),
            min_duration: z.coerce
              .number()
              .optional()
              .meta({ description: 'Minimum stay duration in minutes' }),
            start: iso8601DateTimeSchema.meta({
              description: 'Start date/time',
            }),
          }),
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: detectedLocationsResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get detected locations',
        tags: ['Locations'],
      },
    },
    '/locations/detected/promote': {
      post: {
        description: 'Create a named location from detected coordinates.',
        requestBody: {
          content: {
            'application/json': { schema: promoteDetectedLocationBodySchema },
          },
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: addNamedLocationResponseSchema },
            },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Promote detected location',
        tags: ['Locations'],
      },
    },
    '/locations/detected/stored': {
      get: {
        description: 'Get all stored detected locations with visit statistics.',
        responses: {
          200: {
            content: {
              'application/json': { schema: detectedLocationsResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get stored detected locations',
        tags: ['Locations'],
      },
    },
    '/locations/named': {
      get: {
        description: 'Get all user-defined named locations.',
        responses: {
          200: {
            content: {
              'application/json': { schema: namedLocationsResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get named locations',
        tags: ['Locations'],
      },
      post: {
        description: 'Create a named location.',
        requestBody: {
          content: {
            'application/json': { schema: addNamedLocationBodySchema },
          },
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: addNamedLocationResponseSchema },
            },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Add named location',
        tags: ['Locations'],
      },
    },
    '/locations/named/{id}': {
      delete: {
        description: 'Delete a named location by its ID.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Location ID' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Location not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Delete named location',
        tags: ['Locations'],
      },
      patch: {
        description: 'Update an existing named location.',
        requestBody: {
          content: {
            'application/json': { schema: updateNamedLocationBodySchema },
          },
        },
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Location ID' }),
          }),
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: addNamedLocationResponseSchema },
            },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Location not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Update named location',
        tags: ['Locations'],
      },
    },

    '/status': {
      get: {
        description:
          'Public facts about this server the login and signup pages read: the signup mode, billing, contacts, whether it has an official feed and public tag pages, and whether it sends email (`email_enabled`: the login page offers a password reset or passkey recovery link only then).',
        responses: {
          200: {
            content: { 'application/json': { schema: serverStatusResponseSchema } },
            description: 'Server status',
          },
        },
        summary: 'Server status',
        tags: ['Auth'],
      },
    },
    '/auth/logout': {
      post: {
        summary: 'Revoke the current session',
        tags: ['Auth'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Session revoked',
            content: { 'application/json': { schema: baseResponseSchema } },
          },
        },
      },
    },
    '/auth/connections': {
      get: {
        summary: 'List your connected MCP clients',
        tags: ['Auth'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Account-owned authorizations',
            content: { 'application/json': { schema: connectedGrantsResponseSchema } },
          },
        },
      },
    },
    '/auth/connections/{id}': {
      delete: {
        summary: 'Revoke a connected MCP client',
        tags: ['Auth'],
        security: [{ bearerAuth: [] }],
        requestParams: { path: z.object({ id: z.string().uuid() }) },
        responses: {
          200: {
            description: 'Authorization revoked',
            content: { 'application/json': { schema: baseResponseSchema } },
          },
          404: { description: 'Connection not found' },
        },
      },
    },
    '/login': {
      post: {
        description: 'Authenticate with username and password to receive a revocable session token.',
        requestBody: {
          content: { 'application/json': { schema: loginBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: loginResponseSchema } },
            description: 'Successful login',
          },
          401: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Invalid credentials',
          },
        },
        summary: 'Login',
        tags: ['Auth'],
      },
    },
    '/metric-catalog': {
      get: {
        description:
          "List Aurboda's built-in metrics for lab values, circumferences and body composition, each with the unit it is stored in and the other units it accepts with their conversion. `in_use` says whether the user already has a metric of that name and `in_use_unit` the unit of that metric, which wins over the catalogue's. A metric not in use becomes one of the user's custom metrics the first time `POST /metrics`, `POST /metrics/bulk` or a report entry uses its name or an alias. `q` matches word prefixes of the name, display name and aliases.",
        requestParams: { query: metricCatalogQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: metricCatalogResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Invalid query',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List built-in metric catalogue',
        tags: ['Metrics'],
      },
    },
    '/metrics': {
      post: {
        description:
          'Add a manual health metric measurement. `metric` may be a name or alias from the built-in metric catalogue (`GET /metric-catalog`), which is added on first use; `unit` converts the value to the unit the metric is stored in, and a unit that cannot be converted is refused.',
        requestBody: {
          content: { 'application/json': { schema: addMetricBodySchema } },
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: addMetricResponseSchema },
            },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Add manual metric',
        tags: ['Metrics'],
      },
    },
    '/metrics/bucketed': {
      get: {
        requestParams: { query: queryMetricsBucketedQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: queryMetricsBucketedResponseSchema } },
            description: 'Aggregated metrics by time bucket',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Query bucketed metrics',
        tags: ['Metrics'],
      },
    },
    '/metrics/{metric}': {
      get: {
        description:
          'Query health metrics for a time range. Returns time series data with timestamps and values.',
        requestParams: {
          path: z.object({ metric: metricTypeSchema }),
          query: z.object({
            end: iso8601DateTimeSchema.meta({ description: 'End date/time' }),
            start: iso8601DateTimeSchema.meta({
              description: 'Start date/time',
            }),
          }),
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: queryMetricsResponseSchema },
            },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
          401: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unauthorized',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Query time series metrics',
        tags: ['Metrics'],
      },
    },

    '/period-summary': {
      get: {
        description: `Get aggregated statistics for a time period. Returns min/max/avg/stddev for each metric, trend compared to previous period, and data completeness. ${timeWeightedAveragesNote}`,
        requestParams: {
          query: z.object({
            end: iso8601DateTimeSchema.meta({ description: 'End date/time' }),
            metrics: z.string().meta({ description: 'Comma-separated list of metrics' }),
            start: iso8601DateTimeSchema.meta({
              description: 'Start date/time',
            }),
          }),
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: periodSummaryResponseSchema },
            },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get period summary',
        tags: ['Summary'],
      },
    },

    '/productivity': {
      get: {
        description: 'Get RescueTime productivity data for a time range.',
        requestParams: {
          query: z.object({
            end: iso8601DateTimeSchema.meta({ description: 'End date/time' }),
            start: iso8601DateTimeSchema.meta({
              description: 'Start date/time',
            }),
          }),
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: productivityResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get productivity data',
        tags: ['Productivity'],
      },
    },
    '/productivity/coverage': {
      get: {
        description:
          'Earliest and latest active stored app-usage timestamps across all sources for the authenticated account. Empty history returns null bounds.',
        responses: {
          200: {
            content: { 'application/json': { schema: productivityCoverageResponseSchema } },
            description: 'Successful response',
          },
          401: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Authentication required',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get stored usage coverage',
        tags: ['Productivity'],
      },
    },
    '/productivity/top-apps': {
      get: {
        description:
          'Screen time in a time window grouped by app, leaving out categories excluded from screen time: total hours, distinct apps and the most used apps.',
        requestParams: { query: topAppsQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: topAppsResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Top apps by screen time',
        tags: ['Productivity'],
      },
    },
    '/sync/{recordType}': {
      post: {
        description:
          'Upload Health Connect records of a specific type (e.g., HeartRateRecord, SleepSessionRecord, MindfulnessSessionRecord).',
        requestBody: {
          content: {
            'application/json': { schema: healthConnectSyncBodySchema },
          },
        },
        requestParams: {
          path: z.object({
            recordType: z.string().meta({ description: 'Health Connect record type name' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: syncResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Sync Health Connect records',
        tags: ['Sync'],
      },
    },

    '/sync/daily-aggregates': {
      post: {
        description: 'Upload daily aggregate data from Health Connect (steps, distance, calories, floors).',
        requestBody: {
          content: {
            'application/json': { schema: dailyAggregatesBodySchema },
          },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: syncResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Sync daily aggregates',
        tags: ['Sync'],
      },
    },
    '/sync/deletions': {
      post: {
        description: 'Report deleted Health Connect records that should be removed from the backend.',
        requestBody: {
          content: {
            'application/json': { schema: healthConnectDeletionsBodySchema },
          },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: syncResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Sync Health Connect deletions',
        tags: ['Sync'],
      },
    },
    '/sync/oura': {
      post: {
        description:
          'Sync data from Oura Ring API. Fetches cardiovascular age, readiness, resilience, sleep scores, meditation sessions, and tags.',
        requestBody: {
          content: { 'application/json': { schema: syncOuraBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: syncResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Sync Oura data',
        tags: ['Sync'],
      },
    },

    '/reminders': {
      get: {
        security: [{ bearerAuth: [] }],
        tags: ['Notifications'],
        summary: 'List custom reminders and scheduler availability',
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: remindersResponseSchema } },
          },
          400: {
            description: 'Invalid reminder',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          404: {
            description: 'Reminder not found',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          409: {
            description: 'Reminder limit or test rate limit',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
        },
      },
      post: {
        security: [{ bearerAuth: [] }],
        tags: ['Notifications'],
        summary: 'Create a custom reminder',
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: reminderResponseSchema } },
          },
          400: {
            description: 'Invalid reminder',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          404: {
            description: 'Reminder not found',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          409: {
            description: 'Reminder limit or test rate limit',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
        },
        requestBody: { required: true, content: { 'application/json': { schema: addReminderBodySchema } } },
      },
    },
    '/reminders/{id}': {
      patch: {
        security: [{ bearerAuth: [] }],
        tags: ['Notifications'],
        summary: 'Update or pause a custom reminder',
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: reminderResponseSchema } },
          },
          400: {
            description: 'Invalid reminder',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          404: {
            description: 'Reminder not found',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          409: {
            description: 'Reminder limit or test rate limit',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
        },
        requestBody: {
          required: true,
          content: { 'application/json': { schema: updateReminderBodySchema } },
        },
        requestParams: { path: z.object({ id: z.string().uuid() }) },
      },
      delete: {
        security: [{ bearerAuth: [] }],
        tags: ['Notifications'],
        summary: 'Delete a custom reminder',
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: baseResponseSchema } },
          },
          400: {
            description: 'Invalid reminder',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          404: {
            description: 'Reminder not found',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          409: {
            description: 'Reminder limit or test rate limit',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
        },
        requestParams: { path: z.object({ id: z.string().uuid() }) },
      },
    },
    '/reminders/{id}/test': {
      post: {
        security: [{ bearerAuth: [] }],
        tags: ['Notifications'],
        summary: 'Queue a test notification (one per account per minute)',
        responses: {
          200: {
            description: 'Successful response',
            content: { 'application/json': { schema: reminderTestResponseSchema } },
          },
          400: {
            description: 'Invalid reminder',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          404: {
            description: 'Reminder not found',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          409: {
            description: 'Reminder limit or test rate limit',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
        },
        requestParams: { path: z.object({ id: z.string().uuid() }) },
      },
    },
    '/notifications': {
      get: {
        description:
          'The newest notifications first, keyset-paginated. By default the in-app ones (the bell); `push_only` lists those meant for push delivery instead, which a device poller reads with `unread_only` and `after` (its high-water mark). `unread_count` always counts every unread in-app notification.',
        requestParams: { query: notificationsQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: notificationsResponseSchema } },
            description: 'A page of notifications',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List notifications',
        tags: ['Notifications'],
      },
    },
    '/notifications/read-all': {
      post: {
        description: 'Mark every unread notification read.',
        responses: {
          200: {
            content: { 'application/json': { schema: markAllNotificationsReadResponseSchema } },
            description: 'How many were marked read',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Mark all notifications read',
        tags: ['Notifications'],
      },
    },
    '/notifications/types': {
      get: {
        description:
          "Every notification type this user can receive, with the user's in-app and push switches (both default on). Admin-only types are listed for admins only.",
        responses: {
          200: {
            content: { 'application/json': { schema: notificationTypesResponseSchema } },
            description: 'The notification types and their switches',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List notification types',
        tags: ['Notifications'],
      },
    },
    '/notifications/types/{type}': {
      put: {
        description:
          'Turn a notification type on or off in-app and/or as a push. Applies to notifications raised from now on. With both off, the type is not stored at all.',
        requestBody: { content: { 'application/json': { schema: setNotificationPreferenceBodySchema } } },
        requestParams: {
          path: z.object({ type: z.string().meta({ description: 'The notification type' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: setNotificationPreferenceResponseSchema } },
            description: 'The type and its switches after the change',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Neither switch given',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such notification type for this user',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Set a notification preference',
        tags: ['Notifications'],
      },
    },
    '/notifications/{id}/actions/{key}': {
      post: {
        description:
          'Run one of the actions a notification offers (its `actions` list). The server decides what the action does; running one marks the notification read and clears its actions, so an action runs at most once.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'Notification ID' }),
            key: z.string().meta({ description: 'The action key, from the notification’s `actions`' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: notificationResponseSchema } },
            description: 'The revised notification',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such notification, or it offers no such action (any more)',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The action could not be done (e.g. the activity was already shared)',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Run a notification action',
        tags: ['Notifications'],
      },
    },
    '/notifications/{id}/read': {
      post: {
        description: 'Mark one notification read. Marking an already read one keeps its first `read_at`.',
        requestParams: {
          path: z.object({ id: z.string().uuid().meta({ description: 'Notification ID' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: notificationResponseSchema } },
            description: 'The notification',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Notification not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Mark a notification read',
        tags: ['Notifications'],
      },
    },

    '/sync/outbound': {
      get: {
        description:
          'Get pending outbound sync entries. The Android app polls this to discover changes that need to be written to Health Connect.',
        responses: {
          200: {
            content: {
              'application/json': { schema: outboundSyncResponseSchema },
            },
            description: 'Pending outbound sync entries',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get pending outbound sync entries',
        tags: ['Sync'],
      },
    },

    '/sync/outbound/ack': {
      post: {
        description:
          'Acknowledge that outbound sync entries have been written to Health Connect. Optionally includes the Health Connect record ID for future reference.',
        requestBody: {
          content: {
            'application/json': { schema: outboundSyncAckBodySchema },
          },
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: outboundSyncAckResponseSchema },
            },
            description: 'Acknowledgement result',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Acknowledge outbound sync entries',
        tags: ['Sync'],
      },
    },
    '/sync/rescuetime': {
      post: {
        description:
          'Sync productivity data from RescueTime API. Fetches application and website usage with productivity scores.',
        requestBody: {
          content: { 'application/json': { schema: syncRescueTimeBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: syncResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Sync RescueTime data',
        tags: ['Sync'],
      },
    },

    '/sync/media': {
      post: {
        description:
          "Push media plays (videos, music, podcasts) from an MPRIS logger. Plays are stored as raw records deduplicated by id, so re-posting a batch is safe. Triggers deduction rule evaluation over the plays' time span.",
        requestBody: {
          content: { 'application/json': { schema: syncMediaBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: mediaSyncResponseSchema } },
            description: 'Plays stored',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Push media plays',
        tags: ['Sync'],
      },
    },
    '/media/plays': {
      get: {
        description:
          'Media plays in a time window: MPRIS plays plus Last.fm scrobbles that are not duplicates of an MPRIS play. kind and played_ratio are derived at read time.',
        requestParams: { query: mediaPlaysQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: mediaPlaysResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Query media plays',
        tags: ['Media'],
      },
    },
    '/media/plays/top': {
      get: {
        description:
          'Plays in a time window grouped by artist, album ("artist — album") or track ("artist — title"): the total plays, the distinct count and the most played.',
        requestParams: { query: topMediaQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: topMediaResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Top artists, albums or tracks',
        tags: ['Media'],
      },
    },
    '/media/play': {
      get: {
        description:
          'One media play by id: an MPRIS play id, or a Last.fm scrobble external id when no MPRIS play has it. The id is a query parameter because Last.fm ids can contain "/".',
        requestParams: { query: mediaPlayQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: mediaPlayResponseSchema } },
            description: 'Successful response',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get a media play',
        tags: ['Media'],
      },
    },

    '/sync/gravl': {
      post: {
        description:
          'Sync strength workouts from Gravl (gravl.ai): exercises with per-set weight, reps, RPE and set type. A workout that already reached Aurboda through Health Connect is enriched in place; otherwise a strength_training activity is created. Requires a Gravl OAuth connection or a personal token in user settings.',
        requestBody: {
          content: { 'application/json': { schema: syncGravlBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: gravlSyncResponseSchema } },
            description: 'Sync result',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Gravl integration unavailable',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Sync Gravl workouts',
        tags: ['Sync'],
      },
    },
    '/sync/gravl/status': {
      get: {
        description: 'Current Gravl sync state: last sync time, status, error and rate-limit hold.',
        responses: {
          200: {
            content: { 'application/json': { schema: gravlSyncStatusResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get Gravl sync status',
        tags: ['Sync'],
      },
    },

    '/sync/weather': {
      post: {
        description:
          'Fetch the hourly weather (WMO code, temperature, precipitation, wind speed) from Open-Meteo for the places in your location history, sending only coordinates rounded to 0.1°. Each hour gets the last location fix at or before its middle, carried forward up to 7 days. The first sync or full_resync covers the last 90 days; later syncs continue from 48 hours before the last sync; start_date requests historical weather, capped at 366 days per call. Dates older than 90 days use the archive. At most 20 rounded locations per run, the most used first: the scheduler continues a first sync by itself, a start_date fetch that reports cells_deferred is finished by fetching again. Requires weather_enabled in user settings.',
        requestBody: {
          content: { 'application/json': { schema: syncWeatherBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: weatherSyncResponseSchema } },
            description: 'Sync result',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Sync weather',
        tags: ['Sync'],
      },
    },
    '/sync/weather/status': {
      get: {
        description: 'Current weather sync state: last sync time, status and error.',
        responses: {
          200: {
            content: { 'application/json': { schema: weatherSyncStatusResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get weather sync status',
        tags: ['Sync'],
      },
    },
    '/sync/weather/state': {
      delete: {
        description:
          'Forget the weather sync state, the last sync time included, so the next sync is a first sync. Stored weather is kept.',
        responses: {
          200: {
            content: { 'application/json': { schema: syncResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Reset weather sync state',
        tags: ['Sync'],
      },
    },
    '/weather': {
      get: {
        description:
          "The stored hourly weather where you were, for a calendar day (date, with tz) or a span (start and end; every hour that overlaps it), with a summary. A day's summary follows the rounded location where most of its hours were spent, and its condition the hours 07:00–21:59 when any of them has a code. The same as the get_weather MCP tool.",
        requestParams: { query: weatherQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: weatherResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Neither or both of date and start/end given',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get the weather for a day or span',
        tags: ['Weather'],
      },
    },
    '/sync/home-assistant': {
      post: {
        description:
          "Pull the phone's positions from Home Assistant's history API (the configured device_tracker.* or person.* entity) and store them as locations with source home_assistant; the zone the state names becomes the location's region. A first sync or full_resync covers the last 10 days (or from start_date); later syncs continue from the last sync with a 5-minute overlap. Points inside an activity that has its own GPS track are soft-deleted. Requires home_assistant_url, home_assistant_token and home_assistant_entity_id in user settings.",
        requestBody: {
          content: { 'application/json': { schema: syncHomeAssistantBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: homeAssistantSyncResponseSchema } },
            description: 'Sync result',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Home Assistant integration unavailable',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Sync Home Assistant locations',
        tags: ['Sync'],
      },
    },
    '/sync/home-assistant/status': {
      get: {
        description: 'Current Home Assistant sync state: last sync time, status and error.',
        responses: {
          200: {
            content: { 'application/json': { schema: homeAssistantSyncStatusResponseSchema } },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get Home Assistant sync status',
        tags: ['Sync'],
      },
    },
    '/home-assistant/entities': {
      get: {
        description:
          'List the person.* and device_tracker.* entities of the configured Home Assistant server that currently carry coordinates, to pick the one to pull locations from. Needs home_assistant_url and home_assistant_token in user settings; doubles as a connection test.',
        responses: {
          200: {
            content: { 'application/json': { schema: homeAssistantEntitiesResponseSchema } },
            description: 'Trackable entities, person.* first',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Home Assistant URL or token not set',
          },
          502: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Home Assistant could not be reached or rejected the request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List Home Assistant tracker entities',
        tags: ['Sync'],
      },
    },

    '/sync/status': {
      get: {
        description:
          'Get the current sync status for Oura and RescueTime data sources. Shows last sync time, status, and any errors.',
        requestParams: {
          query: z.object({
            provider: z.enum(['oura', 'rescuetime', 'all']).optional().meta({
              description: 'Provider to check',
            }),
          }),
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: syncStatusResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get sync status',
        tags: ['Sync'],
      },
    },

    '/webauthn/auth/options': {
      post: {
        description:
          'Begin a WebAuthn authentication ceremony. Username is optional (discoverable credentials).',
        requestBody: {
          content: { 'application/json': { schema: webauthnAuthOptionsBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: webauthnAuthOptionsResponseSchema } },
            description: 'Successful response',
          },
        },
        summary: 'Get authentication options',
        tags: ['Auth'],
      },
    },
    '/webauthn/auth/verify': {
      post: {
        description: 'Complete a WebAuthn authentication ceremony and receive an auth token.',
        requestBody: {
          content: { 'application/json': { schema: webauthnAuthVerifyBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: webauthnAuthVerifyResponseSchema } },
            description: 'Successful response',
          },
          401: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Verification failed',
          },
        },
        summary: 'Verify authentication assertion',
        tags: ['Auth'],
      },
    },
    '/webauthn/credentials': {
      get: {
        description: "List the authenticated user's registered passkeys.",
        responses: {
          200: {
            content: { 'application/json': { schema: webauthnCredentialsResponseSchema } },
            description: 'Registered passkeys',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List passkeys',
        tags: ['Auth'],
      },
    },
    '/webauthn/credentials/{id}': {
      delete: {
        description: 'Delete a registered passkey by its credential ID.',
        requestParams: {
          path: z.object({ id: z.string().meta({ description: 'Credential ID (base64url)' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Deleted',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Delete passkey',
        tags: ['Auth'],
      },
      patch: {
        description: 'Rename a registered passkey.',
        requestBody: {
          content: { 'application/json': { schema: webauthnUpdateCredentialBodySchema } },
        },
        requestParams: {
          path: z.object({ id: z.string().meta({ description: 'Credential ID (base64url)' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Updated',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Rename passkey',
        tags: ['Auth'],
      },
    },
    '/webauthn/signup/options': {
      post: {
        description:
          'Begin a passkey-only signup. Validates the desired username and signup mode (and invitation if required), then returns WebAuthn registration options. The user is not yet created.',
        requestBody: {
          content: { 'application/json': { schema: webauthnSignupOptionsBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: webauthnSignupOptionsResponseSchema } },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request (invalid username, taken username, etc.)',
          },
          403: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Signup closed or invitation invalid',
          },
        },
        summary: 'Begin passkey-only signup',
        tags: ['Auth'],
      },
    },
    '/webauthn/signup/verify': {
      post: {
        description:
          'Complete a passkey-only signup. On success the Postgres user is created with an internally-generated random password, the credential is bound, and an auth token is returned.',
        requestBody: {
          content: { 'application/json': { schema: webauthnSignupVerifyBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: webauthnSignupVerifyResponseSchema } },
            description: 'Successful signup',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Verification failed',
          },
        },
        summary: 'Complete passkey-only signup',
        tags: ['Auth'],
      },
    },
    '/webauthn/register/options': {
      post: {
        description: 'Begin a WebAuthn registration ceremony for the authenticated user.',
        responses: {
          200: {
            content: { 'application/json': { schema: webauthnRegistrationOptionsResponseSchema } },
            description: 'Registration options',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get registration options',
        tags: ['Auth'],
      },
    },
    '/webauthn/register/verify': {
      post: {
        description: 'Verify and persist a new passkey for the authenticated user.',
        requestBody: {
          content: { 'application/json': { schema: webauthnRegistrationVerifyBodySchema } },
        },
        responses: {
          200: {
            content: { 'application/json': { schema: webauthnRegistrationVerifyResponseSchema } },
            description: 'Verification result',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Verify registration',
        tags: ['Auth'],
      },
    },

    '/oauth/connections': {
      get: {
        description:
          'List active OAuth client grants for the authenticated browser account only. Requires its normal account session token, not an OAuth connector token.',
        responses: {
          200: {
            content: { 'application/json': { schema: oauthConnectionsResponseSchema } },
            description: 'Account connections',
          },
          401: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unauthorized',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List your AI connections',
        tags: ['Auth'],
      },
    },
    '/oauth/connections/revoke': {
      post: {
        description:
          'Revoke all access and refresh tokens and unused authorization codes belonging to this account and client. Requires its normal account session token; does not accept a target username.',
        requestBody: { content: { 'application/json': { schema: revokeOAuthConnectionBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Connection revoked (also returned when already absent)',
          },
          401: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unauthorized',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Revoke your AI connection',

        tags: ['Auth'],
      },
    },
    '/auth/oidc/providers': {
      get: {
        description:
          'The enabled single sign-on (OpenID Connect) providers, for the login and signup pages. Public.',
        responses: {
          200: {
            content: { 'application/json': { schema: oidcPublicProvidersResponseSchema } },
            description: 'Enabled providers',
          },
        },
        summary: 'List sign-in providers',
        tags: ['Auth'],
      },
    },
    '/auth/oidc/{provider}/start': {
      post: {
        description:
          "Begin a login (or a signup, when the provider allows it) through a provider: returns the provider's authorization URL to send the browser to. Authorization Code with PKCE; the state, nonce and verifier stay on the server.",
        requestBody: { content: { 'application/json': { schema: oidcStartBodySchema } } },
        requestParams: { path: z.object({ provider: z.string().meta({ description: 'Provider id' }) }) },
        responses: {
          200: {
            content: { 'application/json': { schema: oidcStartResponseSchema } },
            description: 'Where to send the browser',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such enabled provider',
          },
          502: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The provider could not be reached',
          },
        },
        summary: 'Start a provider sign-in',
        tags: ['Auth'],
      },
    },
    '/auth/oidc/callback': {
      get: {
        description:
          'The one redirect URI registered with every provider. Always answers with a 302 to the web: /login/oidc#code=… after a login, /signup/oidc#code=… for a new account, /settings/oidc-link#code=… for a link, or /login?oidc_error=<code> (/settings?oidc_error=<code> for a link) when it fails. Nothing is signed in or linked here: the browser that started the flow trades the code together with the verifier its start answered with, and the session token never travels in a URL.',
        requestParams: { query: oidcCallbackQuerySchema },
        responses: { 302: { description: 'Redirect to the web' } },
        summary: 'Provider redirect target',
        tags: ['Auth'],
      },
    },
    '/auth/oidc/exchange': {
      post: {
        description:
          'Trade the one-time login code (valid 60 seconds) and the verifier of the start for a session token.',
        requestBody: { content: { 'application/json': { schema: oidcExchangeBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: oidcLoginResponseSchema } },
            description: 'Signed in',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown, used or expired code, or a verifier that does not match it',
          },
        },
        summary: 'Finish a provider login',
        tags: ['Auth'],
      },
    },
    '/auth/oidc/signup-info': {
      get: {
        description:
          'What the provider said about a new user, for the signup form: the provider, the email and a suggested username. Does not use up the code (valid 5 minutes).',
        requestParams: { query: oidcSignupInfoQuerySchema },
        responses: {
          200: {
            content: { 'application/json': { schema: oidcSignupInfoResponseSchema } },
            description: 'The signup details',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown, used or expired code',
          },
        },
        summary: 'Provider signup details',
        tags: ['Auth'],
      },
    },
    '/auth/oidc/signup': {
      post: {
        description:
          'Create an account for a provider identity with the chosen username, link the identity and sign in. Needs the verifier of the start. Goes through the same checks as a password signup; the account has no password its user knows.',
        requestBody: { content: { 'application/json': { schema: oidcSignupBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: oidcLoginResponseSchema } },
            description: 'Signed up and in',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Invalid username, or an expired code or a verifier that does not match it',
          },
          403: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Signup closed or invitation invalid',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Username taken, or the identity is linked already',
          },
        },
        summary: 'Sign up through a provider',
        tags: ['Auth'],
      },
    },
    '/account/oidc/{provider}/link/start': {
      post: {
        description:
          "Begin linking a provider identity to the signed-in account: returns the provider's authorization URL. Web only, like the rest of linking.",
        requestParams: { path: z.object({ provider: z.string().meta({ description: 'Provider id' }) }) },
        responses: {
          200: {
            content: { 'application/json': { schema: oidcStartResponseSchema } },
            description: 'Where to send the browser',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such enabled provider',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Start linking a provider',
        tags: ['Auth'],
      },
    },
    '/account/oidc/link/complete': {
      post: {
        description:
          "Finish linking: the code the provider's redirect put on /settings/oidc-link (valid 5 minutes) and the verifier of the link start, from the account that started it.",
        requestBody: { content: { 'application/json': { schema: oidcLinkCompleteBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: baseResponseSchemaMeta } },
            description: 'Linked (or linked to this account already)',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Unknown, used or expired code, another account, or a verifier that does not match',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The identity is linked to another account',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Complete linking a provider',
        tags: ['Auth'],
      },
    },
    '/account/oidc/links': {
      get: {
        description:
          'The provider identities linked to the signed-in account, and how many ways it has to log in.',
        responses: {
          200: {
            content: { 'application/json': { schema: oidcLinksResponseSchema } },
            description: 'Linked providers',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List linked providers',
        tags: ['Auth'],
      },
    },
    '/account/oidc/links/{id}': {
      delete: {
        description: 'Unlink a provider identity. Refused when it is the last way the account can log in.',
        requestParams: { path: z.object({ id: z.uuid().meta({ description: 'Link id' }) }) },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Unlinked',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such link',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The last login method',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Unlink a provider',
        tags: ['Auth'],
      },
    },
    '/admin/oidc-providers': {
      get: {
        description:
          'The single sign-on providers, with the redirect URI to register with each. The client secret is never returned. Admin-only.',
        responses: {
          200: {
            content: { 'application/json': { schema: oidcProvidersResponseSchema } },
            description: 'Every provider',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List sign-in providers (admin)',
        tags: ['Auth'],
      },
      post: {
        description:
          'Add a single sign-on provider. The issuer must be https and answer with an OpenID Connect discovery document. Admin-only.',
        requestBody: { content: { 'application/json': { schema: addOidcProviderBodySchema } } },
        responses: {
          201: {
            content: { 'application/json': { schema: oidcProviderResponseSchema } },
            description: 'The added provider',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not an https issuer, or not an OpenID Connect issuer',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The id is taken',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Add a sign-in provider',
        tags: ['Auth'],
      },
    },
    '/admin/oidc-providers/{id}': {
      delete: {
        description:
          'Delete a provider and its links. Refused with the count when a linked user would be left with no way to log in, unless force=true. Admin-only.',
        requestParams: {
          path: z.object({ id: z.string().meta({ description: 'Provider id' }) }),
          query: deleteOidcProviderQuerySchema,
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteOidcProviderResponseSchema } },
            description: 'Deleted',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such provider',
          },
          409: {
            content: { 'application/json': { schema: deleteOidcProviderResponseSchema } },
            description: 'Users would be left without a login method',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Delete a sign-in provider',
        tags: ['Auth'],
      },
      put: {
        description:
          'Change a provider; an omitted field, the client secret included, keeps its value. Admin-only.',
        requestBody: { content: { 'application/json': { schema: updateOidcProviderBodySchema } } },
        requestParams: { path: z.object({ id: z.string().meta({ description: 'Provider id' }) }) },
        responses: {
          200: {
            content: { 'application/json': { schema: oidcProviderResponseSchema } },
            description: 'The changed provider',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not an https issuer, or not an OpenID Connect issuer',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such provider',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Change a sign-in provider',
        tags: ['Auth'],
      },
    },

    '/export/dump-link': {
      post: {
        description:
          "Issue a short-lived link to download the authenticated user's whole database as a gzipped plain SQL dump (pg_dump). Fails before issuing a link when this server cannot produce the dump.",
        responses: {
          200: {
            content: { 'application/json': { schema: exportDumpLinkResponseSchema } },
            description: 'Download link',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'An export is already running',
          },
          503: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'pg_dump is missing or older than the database server',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Create a database export link',
        tags: ['Settings'],
      },
    },
    '/export/dump': {
      get: {
        description:
          'Stream the database dump named by a token from POST /export/dump-link, as `aurboda-<user>-<date>.sql.gz`. Authenticated by the token alone. See docs/data-export.md for restoring it.',
        requestParams: { query: exportDumpQuerySchema },
        responses: {
          200: {
            content: { 'application/gzip': { schema: z.string().meta({ format: 'binary' }) } },
            description: 'Gzipped plain SQL dump',
          },
          401: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Invalid, expired or spent token',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'An export is already running',
          },
          503: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'pg_dump is missing or older than the database server',
          },
        },
        summary: 'Download a database export',
        tags: ['Settings'],
      },
    },
    '/account': {
      delete: {
        description:
          "Permanently delete the authenticated user's account: the whole database, integration grants, central records and the public profile. Followers on other servers are sent a Delete of the actor, and the username is reserved so it can never be signed up again. Export the data first (POST /export/dump-link) if it should be kept.",
        requestBody: { content: { 'application/json': { schema: deleteAccountBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Account deleted',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'confirm_username does not match the account',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The account no longer exists',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The account is the last admin',
          },
          500: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The account database could not be dropped; retrying is safe',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Delete my account',
        tags: ['Settings'],
      },
    },
    '/admin/users/{username}/password': {
      post: {
        summary: 'Reset a user password',
        description:
          'Admins can set a temporary password without SMTP, including for passkey-only accounts. App access is blocked until the user changes it. Temporary-password sign-in creates a password-change-only session that never becomes a full session. Passkeys remain registered.',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'username', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: adminResetPasswordBodySchema } },
        },
        responses: {
          200: {
            description: 'Password changed',
            content: { 'application/json': { schema: baseResponseSchema } },
          },
          400: {
            description: 'Invalid password or confirmation',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          401: { description: 'Authentication required' },
          403: { description: 'Administrator required' },
          404: { description: 'Account not found' },
          409: { description: 'Account setup incomplete' },
          429: { description: 'Too many resets' },
          503: { description: 'Password change unavailable' },
        },
      },
    },
    '/account/password': {
      get: {
        summary: 'Check whether a password change is required',
        description:
          'Available to normal sessions and matching password-change-only sessions. No reset identifier is disclosed.',
        tags: ['Settings'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Current password requirement',
            content: { 'application/json': { schema: passwordStatusResponseSchema } },
          },
          401: { description: 'Session invalid or retired' },
          503: { description: 'Account access temporarily unavailable' },
        },
      },
      put: {
        summary: 'Change my password',
        description:
          'Requires the current password and a different effective new password. Completes an administrator-required change atomically. When sign_in_required is true, discard the local session and sign in again; temporary-password sessions never gain normal access. Passkeys remain registered. REST-only credential management.',
        tags: ['Settings'],
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: changeAccountPasswordBodySchema } },
        },
        responses: {
          200: {
            description: 'Password changed',
            content: { 'application/json': { schema: passwordChangeResponseSchema } },
          },
          400: {
            description: 'Invalid password',
            content: { 'application/json': { schema: errorResponseSchema } },
          },
          401: { description: 'Authentication required or current password incorrect' },
          404: { description: 'Account not found' },
          409: { description: 'Account setup incomplete' },
          429: { description: 'Too many password attempts' },
          503: { description: 'Password change unavailable' },
        },
      },
    },
    '/account/email': {
      get: {
        description:
          "The authenticated user's email address, whether it is verified, and whether this server sends email. It is private: only the user and the server's admins see it, and it is never public or federated.",
        responses: {
          200: {
            content: { 'application/json': { schema: accountEmailResponseSchema } },
            description: 'The email address, or null',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get my email',
        tags: ['Settings'],
      },
      put: {
        description:
          "Set or clear the authenticated user's email address (null or an empty string clears it). Private: only the user and the server's admins see it. A changed address is unverified; when the server sends email, a verification link goes to it (at most 3 a hour). Allowed for a read-only account.",
        requestBody: { content: { 'application/json': { schema: updateAccountEmailBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: accountEmailResponseSchema } },
            description: 'The email address as stored',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not a valid email address',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description:
              'The account has no account record yet (rare: one is created at the next server start)',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Set my email',
        tags: ['Settings'],
      },
    },
    '/account/email/verification': {
      post: {
        description:
          "Send a new verification link to the authenticated user's email address (valid 24 hours; it replaces any earlier link). At most 3 verification mails per account per hour. Allowed for a read-only account.",
        responses: {
          200: {
            content: { 'application/json': { schema: sendEmailVerificationResponseSchema } },
            description: 'Sent, or already verified',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No email address is set',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'This server does not send email',
          },
          429: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Too many verification mails for this account in the last hour',
          },
          502: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The mail server refused or could not be reached',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Resend my email verification link',
        tags: ['Settings'],
      },
    },
    '/account/email/verify': {
      post: {
        description:
          'Confirm an account email address with the token from its emailed link (the web page `/verify-email?token=…` posts it). Public: the token is the credential. It verifies only while the account still has the address the link was sent to. Unknown, used and expired tokens get the same answer. No MCP twin, like `/login`.',
        requestBody: { content: { 'application/json': { schema: verifyEmailBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: baseResponseSchemaMeta } },
            description: 'The address is verified',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The link is invalid, used or expired',
          },
        },
        summary: 'Verify an email address',
        tags: ['Auth'],
      },
    },
    '/account/password-reset/request': {
      post: {
        summary: 'Ask the administrator for password reset help',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: passwordResetRequestBodySchema } },
        },
        responses: {
          200: { description: 'Request recorded without account lookup' },
          429: { description: 'Too many requests' },
        },
      },
    },
    '/admin/password-reset-requests': {
      get: {
        summary: 'List recent reset requests (administrators only)',
        tags: ['Admin'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Recent requests',
            content: { 'application/json': { schema: passwordResetRequestsResponseSchema } },
          },
        },
      },
    },
    '/account/recovery/request': {
      post: {
        description:
          "Ask for a password reset or passkey recovery link by username or email address. Always the same answer, whatever matched: the lookup and the mail happen afterwards. A username gets a link at that account's verified email; an email address gets one per account with that verified address (at most 5). Unverified addresses never get mail, and an account gets at most 3 links an hour. The link (`/recover?token=…`) is valid 30 minutes, once. Public and rate-limited per client IP. No MCP twin, like `/login`.",
        requestBody: { content: { 'application/json': { schema: recoveryRequestBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: recoveryRequestResponseSchema } },
            description: 'Accepted (says nothing about whether an account matched)',
          },
        },
        summary: 'Request an account recovery link',
        tags: ['Auth'],
      },
    },
    '/account/recovery/complete': {
      post: {
        description:
          "Use a recovery link: with `new_password`, sets the account's password; without it, changes nothing about the password. Either way the answer is a session token like `/login`'s, with the username, so the user can then add a new passkey. The link works once, within 30 minutes, and only while the address it went to is still the account's verified email. Works for a read-only account. Public and rate-limited per client IP. No MCP twin, like `/login`.",
        requestBody: { content: { 'application/json': { schema: recoveryCompleteBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: recoveryCompleteResponseSchema } },
            description: 'Signed in',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The link is invalid, used or expired',
          },
        },
        summary: 'Complete account recovery',
        tags: ['Auth'],
      },
    },
    '/account/plan': {
      get: {
        description:
          "The authenticated user's billing plan and state. With billing enabled, an account whose trial or paid period ended more than the grace period ago is read-only: writes answer 402 with the payment link, while reading, exporting and deleting the account still work.",
        responses: {
          200: {
            content: { 'application/json': { schema: accountPlanResponseSchema } },
            description: 'The plan',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get my plan',
        tags: ['Settings'],
      },
    },
    '/admin/email/test': {
      post: {
        description:
          "Send a fixed test mail with the server's SMTP settings, to `to` or else the admin's own account email (verified or not). The answer carries the SMTP error on failure, to fix the settings by. At most 10 an hour per admin. Admin-only; REST only, like the other server settings.",
        requestBody: { content: { 'application/json': { schema: adminTestEmailBodySchema } } },
        responses: {
          200: {
            content: { 'application/json': { schema: adminTestEmailResponseSchema } },
            description: 'Sent',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No address given and the admin has no account email, or email is not configured',
          },
          429: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Too many test mails',
          },
          502: {
            content: { 'application/json': { schema: adminTestEmailResponseSchema } },
            description: 'The mail server refused or could not be reached; `error` says why',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Send a test mail',
        tags: ['Auth'],
      },
    },
    '/admin/federation/delivery-failures': {
      get: {
        description:
          'The remote servers whose inboxes the outbound delivery queue could not reach, with the status of the latest failure. A server leaves the list when it accepts a delivery again. Recorded only while deliveries are queued (the server has a job queue). Admin-only.',
        responses: {
          200: {
            content: { 'application/json': { schema: federationDeliveryFailuresResponseSchema } },
            description: 'Servers whose latest deliveries failed, most recent failure first',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List failing delivery servers',
        tags: ['Auth'],
      },
    },
    '/admin/federation/resend-post-updates': {
      post: {
        description:
          "Re-send the Update of every public and unlisted post of every user on this server, so remote servers refresh their copy (such as the quote policy Mastodon cached as 'nobody' for posts federated before it was declared). Only Updates are sent, so repeating it is harmless. The posts are listed at once and handed to delivery one after another in the background, where a failed inbox is retried. Admin-only.",
        responses: {
          202: {
            content: { 'application/json': { schema: resendPostUpdatesResponseSchema } },
            description: 'The number of posts whose Update is being queued for re-sending',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'A re-send is already running on this server',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Re-send post Updates',
        tags: ['Auth'],
      },
    },
    '/admin/relays': {
      get: {
        description:
          'The fediverse relays this server subscribes to, with their state. Accepted relays receive the public posts of every user on this server. Admin-only.',
        responses: {
          200: {
            content: { 'application/json': { schema: relaysResponseSchema } },
            description: 'Every relay, oldest first',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List relays',
        tags: ['Auth'],
      },
      post: {
        description:
          'Subscribe to a relay: the instance actor sends it a Follow and the relay stays pending until it answers. Style mastodon takes the relay inbox URL, litepub the relay actor URL. Admin-only.',
        requestBody: { content: { 'application/json': { schema: addRelayBodySchema } } },
        responses: {
          201: {
            content: { 'application/json': { schema: relayResponseSchema } },
            description: 'The added relay',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not an https URL, or one that resolves to a private address',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The relay is already added',
          },
          422: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No relay actor could be resolved at the litepub URL',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Add a relay',
        tags: ['Auth'],
      },
    },
    '/admin/relays/{id}': {
      delete: {
        description:
          'Unsubscribe from a relay: sends it an Undo of the Follow and stops pushing posts to it. Admin-only.',
        requestParams: {
          path: z.object({ id: z.string().uuid().meta({ description: 'Relay id' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Relay removed',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Relay not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Remove a relay',
        tags: ['Auth'],
      },
    },
    '/admin/public-tag-posts/{id}': {
      delete: {
        description:
          'Hide one post from the public tag pages and the official feed: the post is removed and its object id is remembered, so a later Announce or edit does not bring it back. Admin-only.',
        requestParams: {
          path: z.object({
            id: z.string().uuid().meta({ description: 'The post id, as the tag page lists it' }),
          }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: publicTagHiddenPostResponseSchema } },
            description: 'The post is hidden',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'No such post on the tag pages',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Hide a tag page post',
        tags: ['Auth'],
      },
    },
    '/admin/public-tag-hidden': {
      get: {
        description: 'The posts hidden from the public tag pages, newest first, at most 200. Admin-only.',
        responses: {
          200: {
            content: { 'application/json': { schema: publicTagHiddenPostsResponseSchema } },
            description: 'Hidden posts',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List hidden tag page posts',
        tags: ['Auth'],
      },
    },
    '/admin/public-tag-hidden/{id}': {
      delete: {
        description:
          'Stop hiding a post. Nothing is fetched back: the post returns when it is announced or edited again. Admin-only.',
        requestParams: {
          path: z.object({ id: z.string().uuid().meta({ description: 'Id of the hide' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'No longer hidden',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Not hidden',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Unhide a tag page post',
        tags: ['Auth'],
      },
    },
    '/admin/public-tag-blocks': {
      get: {
        description: 'The authors and domains kept off the public tag pages, newest first. Admin-only.',
        responses: {
          200: {
            content: { 'application/json': { schema: publicTagBlocksResponseSchema } },
            description: 'Every block',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'List tag page blocks',
        tags: ['Auth'],
      },
      post: {
        description:
          "Keep an author (kind actor, by actor URI) or a domain and its subdomains (kind domain) off the public tag pages and the official feed. The posts it matches are removed at once and new ones are not stored. This server's own host cannot be blocked. Admin-only.",
        requestBody: { content: { 'application/json': { schema: addPublicTagBlockBodySchema } } },
        responses: {
          201: {
            content: { 'application/json': { schema: publicTagBlockResponseSchema } },
            description: 'The block, and how many posts it removed',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: "Not an http(s) actor URI, not a domain, or this server's own host",
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Already blocked',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Block an author or domain from the tag pages',
        tags: ['Auth'],
      },
    },
    '/admin/public-tag-blocks/{id}': {
      delete: {
        description:
          'Remove a block. Nothing is fetched back: posts return as they are announced or edited again. Admin-only.',
        requestParams: {
          path: z.object({ id: z.string().uuid().meta({ description: 'Block id' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'Block removed',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Block not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Remove a tag page block',
        tags: ['Auth'],
      },
    },
    '/admin/users/{username}/plan': {
      patch: {
        description:
          "Change a user's plan, paid-until date, trial end or note. Payments are recorded by hand. A future paid_until on a trial account switches it to the paid plan. Admin-only.",
        requestBody: { content: { 'application/json': { schema: updateUserPlanBodySchema } } },
        requestParams: {
          path: z.object({ username: z.string().meta({ description: 'Username' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: adminUserPlanResponseSchema } },
            description: 'The updated plan',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'User not found',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: "Change a user's plan",
        tags: ['Auth'],
      },
    },
    '/admin/users/{username}': {
      delete: {
        description:
          'Permanently delete a user, as DELETE /account does for oneself. Admin-only. The last admin cannot be deleted. Running it again for a deletion that failed part-way finishes it, even when the user no longer has a database.',
        requestBody: { content: { 'application/json': { schema: deleteAccountBodySchema } } },
        requestParams: {
          path: z.object({ username: z.string().meta({ description: 'Username' }) }),
        },
        responses: {
          200: {
            content: { 'application/json': { schema: deleteResponseSchema } },
            description: 'User deleted',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'confirm_username does not match the username',
          },
          404: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'User not found',
          },
          409: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The user is the last admin',
          },
          500: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'The user database could not be dropped; retrying is safe',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Delete a user',
        tags: ['Auth'],
      },
    },

    '/data-sources/overview': {
      get: {
        summary: 'Get data sources, data kinds and overlap',
        tags: ['Data sources'],
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Source overview',
            content: { 'application/json': { schema: dataSourcesOverviewResponseSchema } },
          },
        },
      },
    },
    '/treatment-checkins': {
      get: {
        summary: 'List optional session check-ins',
        tags: ['Treatments'],
        security: [{ bearerAuth: [] }],
        requestParams: { query: z.object({ treatment_session_id: z.string().uuid().optional() }) },
        responses: pharmacologyResponses(treatmentCheckinsResponseSchema),
      },
      post: {
        summary: 'Start a current check-in or later reflection',
        tags: ['Treatments'],
        security: [{ bearerAuth: [] }],
        requestBody: pharmacologyRequestBody(addTreatmentReflectionSchema),
        responses: pharmacologyResponses(treatmentCheckinResponseSchema, true),
      },
    },
    '/treatment-checkins/plans/{id}': {
      patch: {
        summary: 'Change reminder preferences',
        tags: ['Treatments'],
        security: [{ bearerAuth: [] }],
        requestBody: pharmacologyRequestBody(treatmentCheckinSettingsSchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(baseResponseSchema),
      },
    },
    '/treatment-checkins/{id}/draft': {
      put: {
        summary: 'Save an unfinished check-in',
        tags: ['Treatments'],
        security: [{ bearerAuth: [] }],
        requestBody: pharmacologyRequestBody(treatmentCheckinEntrySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(treatmentCheckinResponseSchema),
      },
    },
    '/treatment-checkins/{id}/complete': {
      post: {
        summary: 'Complete a check-in once',
        tags: ['Treatments'],
        security: [{ bearerAuth: [] }],
        requestBody: pharmacologyRequestBody(treatmentCheckinEntrySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(treatmentCheckinResponseSchema),
      },
    },
    '/treatment-checkins/{id}/action': {
      post: {
        summary: 'Skip or snooze an optional check-in',
        tags: ['Treatments'],
        security: [{ bearerAuth: [] }],
        requestBody: pharmacologyRequestBody(treatmentCheckinActionSchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(treatmentCheckinResponseSchema),
      },
    },
    '/pharmacology/substances': {
      get: {
        requestParams: { query: pharmacologyListQuerySchema },
        responses: pharmacologyResponses(substancesResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List substances',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(createSubstanceBodySchema),
        responses: pharmacologyResponses(substanceResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Create substance',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/substances/{id}': {
      get: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(substanceResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Get substance',
        tags: ['Pharmacology'],
      },
      patch: {
        requestBody: pharmacologyRequestBody(updateSubstanceBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(substanceResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Update substance',
        tags: ['Pharmacology'],
      },
      delete: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(pharmacologyDeleteResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Archive substance',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/regimens': {
      get: {
        requestParams: { query: pharmacologyListQuerySchema },
        responses: pharmacologyResponses(regimensResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List regimens',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(createRegimenBodySchema),
        responses: pharmacologyResponses(regimenResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Create regimen',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/regimens/{id}': {
      get: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(regimenResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Get regimen',
        tags: ['Pharmacology'],
      },
      patch: {
        requestBody: pharmacologyRequestBody(updateRegimenBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(regimenResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Update regimen',
        tags: ['Pharmacology'],
      },
      delete: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(pharmacologyDeleteResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Archive regimen',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/regimens/{id}/confirm': {
      post: {
        description:
          'Record only explicitly submitted regimen items. Retrying with the same idempotency key is safe.',
        requestBody: pharmacologyRequestBody(confirmRegimenBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(confirmRegimenResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Confirm regimen items',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/administrations': {
      get: {
        requestParams: { query: pharmacologyListQuerySchema },
        responses: pharmacologyResponses(administrationsResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List administration events',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(createAdministrationBodySchema),
        responses: pharmacologyResponses(administrationResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Record administration event',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/administrations/{id}': {
      patch: {
        description: 'Correct an administration after preserving its prior immutable revision.',
        requestBody: pharmacologyRequestBody(updateAdministrationBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(administrationResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Correct administration',
        tags: ['Pharmacology'],
      },
      delete: {
        description: 'Soft-delete an administration after preserving its prior immutable revision.',
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(pharmacologyDeleteResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Void administration',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/administrations/{id}/regimen-confirmation': {
      get: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(administrationsResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List active administrations from a regimen confirmation',
        tags: ['Pharmacology'],
      },
      patch: {
        requestBody: pharmacologyRequestBody(correctRegimenConfirmationBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(administrationsResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Correct all active administrations from a regimen confirmation',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/treatment-types': {
      get: {
        responses: pharmacologyResponses(treatmentTypesResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List treatment types',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(createTreatmentTypeBodySchema),
        responses: pharmacologyResponses(treatmentTypeResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Create treatment type',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/treatment-types/{id}': {
      patch: {
        requestBody: pharmacologyRequestBody(updateTreatmentTypeBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(treatmentTypeResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Update treatment type',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/treatments': {
      get: {
        requestParams: { query: pharmacologyListQuerySchema },
        responses: pharmacologyResponses(treatmentSessionsResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List treatment sessions',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(createTreatmentSessionBodySchema),
        responses: pharmacologyResponses(treatmentSessionResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Create treatment session',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/treatments/{id}': {
      get: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(treatmentSessionResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Get treatment session',
        tags: ['Pharmacology'],
      },
      patch: {
        requestBody: pharmacologyRequestBody(updateTreatmentSessionBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(treatmentSessionResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Update treatment session',
        tags: ['Pharmacology'],
      },
      delete: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(pharmacologyDeleteResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Soft-delete treatment session',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/questionnaires/catalog': {
      get: {
        responses: pharmacologyResponses(questionnaireCatalogResponseSchema),
        summary: 'List optional standardized assessment definitions',
        tags: ['Pharmacology'],
        security: [{ bearerAuth: [] }],
      },
    },
    '/pharmacology/questionnaires': {
      get: {
        responses: pharmacologyResponses(questionnairesResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List questionnaire templates',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(createQuestionnaireBodySchema),
        responses: pharmacologyResponses(questionnaireResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Create questionnaire template',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/questionnaires/{id}': {
      patch: {
        requestBody: pharmacologyRequestBody(updateQuestionnaireBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(questionnaireResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Update questionnaire template',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/assessments': {
      get: {
        requestParams: { query: pharmacologyListQuerySchema },
        responses: pharmacologyResponses(assessmentsResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List assessments',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(submitAssessmentBodySchema),
        responses: pharmacologyResponses(assessmentResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Submit assessment',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/assessments/{id}': {
      patch: {
        requestBody: pharmacologyRequestBody(correctAssessmentBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(assessmentResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Correct assessment',
        tags: ['Pharmacology'],
      },
      delete: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(pharmacologyDeleteResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Soft-delete assessment',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/context-types': {
      get: {
        responses: pharmacologyResponses(contextEventTypesResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List context event types',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(createContextEventTypeBodySchema),
        responses: pharmacologyResponses(contextEventTypeResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Create context event type',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/context-types/{id}': {
      patch: {
        requestBody: pharmacologyRequestBody(updateContextEventTypeBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(contextEventTypeResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Update context event type',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/context-events': {
      get: {
        requestParams: { query: pharmacologyListQuerySchema },
        responses: pharmacologyResponses(contextEventsResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'List context events',
        tags: ['Pharmacology'],
      },
      post: {
        requestBody: pharmacologyRequestBody(createContextEventBodySchema),
        responses: pharmacologyResponses(contextEventResponseSchema, true),
        security: [{ bearerAuth: [] }],
        summary: 'Create context event',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/context-events/{id}': {
      patch: {
        requestBody: pharmacologyRequestBody(updateContextEventBodySchema),
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(contextEventResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Update context event',
        tags: ['Pharmacology'],
      },
      delete: {
        requestParams: { path: pharmacologyIdParams },
        responses: pharmacologyResponses(pharmacologyDeleteResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Soft-delete context event',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/today': {
      get: {
        description: 'Derive a local-day plan without manufacturing administration facts.',
        requestParams: { query: todayQuerySchema },
        responses: pharmacologyResponses(todayResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Get today plan',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/timeline': {
      get: {
        requestParams: { query: pharmacologyTimelineQuerySchema },
        responses: pharmacologyResponses(pharmacologyTimelineResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Get pharmacology timeline',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/insights': {
      get: {
        description:
          'Observational coverage and data-quality summary. Associations do not establish causality.',
        requestParams: { query: insightsQuerySchema },
        responses: pharmacologyResponses(insightsResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Get pharmacology insights',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/export': {
      get: {
        responses: pharmacologyResponses(pharmacologyExportResponseSchema),
        security: [{ bearerAuth: [] }],
        summary: 'Export pharmacology JSON',
        tags: ['Pharmacology'],
      },
    },
    '/pharmacology/export.csv': {
      get: {
        responses: {
          200: { content: { 'text/csv': { schema: z.string() } }, description: 'Tabular CSV export' },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Export pharmacology CSV',
        tags: ['Pharmacology'],
      },
    },

    '/user/settings': {
      get: {
        description:
          'Get user settings including birth date and effective HR zones. HR zones are used to calculate time spent in different heart rate zones during exercise.',
        responses: {
          200: {
            content: {
              'application/json': { schema: userSettingsResponseSchema },
            },
            description: 'Successful response',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Get user settings',
        tags: ['Settings'],
      },
      patch: {
        description:
          'Update user settings. Can set birth date (for age-based HR zones) and/or custom HR zone thresholds.',
        requestBody: {
          content: {
            'application/json': { schema: updateSettingsInputSchema },
          },
        },
        responses: {
          200: {
            content: {
              'application/json': { schema: userSettingsResponseSchema },
            },
            description: 'Successful response',
          },
          400: {
            content: { 'application/json': { schema: errorResponseSchema } },
            description: 'Bad request',
          },
        },
        security: [{ bearerAuth: [] }],
        summary: 'Update user settings',
        tags: ['Settings'],
      },
    },
  },
  servers: [
    { description: 'Production', url: 'https://aurboda.net/api' },
    { description: 'Development', url: 'http://localhost:3000' },
  ],
  tags: [
    { description: 'Authentication', name: 'Auth' },
    { description: 'Health metric goals and progress tracking', name: 'Goals' },
    { description: 'Time series health metrics', name: 'Metrics' },
    { description: 'Daily and period summaries', name: 'Summary' },
    { description: 'Sleep, exercise, meditation sessions', name: 'Activities' },
    { description: 'Media plays (videos, music, podcasts)', name: 'Media' },
    { description: 'Federated challenges: hosted, joined, and public standings', name: 'Challenges' },
    { description: 'Social feed: posts, timeline and public tag pages', name: 'Feed' },
    { description: 'Named and detected locations', name: 'Locations' },
    { description: 'Notifications: the bell, read state and per-type switches', name: 'Notifications' },
    { description: 'RescueTime productivity data', name: 'Productivity' },
    { description: 'User settings and preferences', name: 'Settings' },
    {
      description: 'Medications, supplements, treatments, assessments, and recovery observations',
      name: 'Pharmacology',
    },
    {
      description: 'Data synchronization with external services',
      name: 'Sync',
    },
    { description: 'Hourly weather where you were, from Open-Meteo', name: 'Weather' },
  ],
})

// Admin routes are left out: an admin is never read-only, so the gate never refuses one.
const WRITE_METHODS = ['post', 'put', 'patch', 'delete'] as const
const mayBeRefusedWhenReadOnly = (path: string, method: string) =>
  !isAllowedWhenReadOnly(method, path) && !path.startsWith('/admin/')

interface GeneratedOperation {
  responses?: Record<string, unknown>
  security?: Record<string, unknown>[]
}

openApiDocument.components = {
  ...openApiDocument.components,
  responses: {
    ...openApiDocument.components?.responses,
    AccountReadOnly: {
      content: { 'application/json': { schema: { $ref: '#/components/schemas/AccountReadOnlyResponse' } } },
      description:
        'The account is read-only: its plan expired past the grace period, so no new data is stored until it is renewed',
    },
  },
}
for (const [path, item] of Object.entries(openApiDocument.paths ?? {})) {
  for (const method of WRITE_METHODS) {
    const operation = (item as Record<string, GeneratedOperation | undefined>)[method]
    if (!operation?.security?.some((s) => 'bearerAuth' in s)) continue
    if (!mayBeRefusedWhenReadOnly(path, method)) continue
    operation.responses = { ...operation.responses, 402: { $ref: '#/components/responses/AccountReadOnly' } }
  }
}

fs.mkdirSync('./generated', { recursive: true })
fs.writeFileSync('./generated/openapi.yaml', yaml.stringify(openApiDocument, { compat: 'yaml-1.1' }))
fs.writeFileSync('./generated/openapi.json', JSON.stringify(openApiDocument, null, 2))

console.info('Generated OpenAPI specification:')
console.info('  - generated/openapi.yaml')
console.info('  - generated/openapi.json')
