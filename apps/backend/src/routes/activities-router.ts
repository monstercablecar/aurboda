/** Productivity routes live in productivity-router.ts. */
import {
  sleepComparisonQuerySchema,
  type SleepComparisonQuery,
  type SleepComparisonResponse,
  type ActivitiesQuery,
  activitiesQuerySchema,
  type ActivitiesResponse,
  type ActivityComputedMetrics,
  type ActivityConflictError,
  type ActivityDetailResponse,
  type ActivityFullDetailQuery,
  activityFullDetailQuerySchema,
  type ActivityFullDetailResponse,
  type ActivityItemHistoryQuery,
  activityItemHistoryQuerySchema,
  type ActivityItemHistoryResponse,
  type ActivityNeighborsQuery,
  activityNeighborsQuerySchema,
  type ActivityNeighborsResponse,
  type ActivityRouteSummary,
  type ActivityTrackResponse,
  type AddActivityBody,
  addActivityBodySchema,
  type AddActivityResponse,
  type DeleteActivityResponse,
  type MergeActivitiesBody,
  mergeActivitiesBodySchema,
  type MergeActivitiesResponse,
  type NearbyActivitiesResponse,
  type RecentActivitiesQuery,
  recentActivitiesQuerySchema,
  type RecentActivitiesResponse,
  type ResyncActivityDetailResponse,
  type RunningActivitiesResponse,
  type StartActivityBody,
  startActivityBodySchema,
  type StopActivityBody,
  stopActivityBodySchema,
  type UpdateActivityBody,
  updateActivityBodySchema,
  type UpdateActivityResponse,
} from '@aurboda/api-spec'
import multer from 'multer'
import { z } from 'zod'

import type { ActivitySpan } from '../integrations/gps-precedence.ts'
import type { ActivityNotifier } from '../services/deduction-queue.ts'

import {
  blendGroupData,
  getActivityById,
  getActivityTrack,
  getAllActivityTypeNames,
  getDeductionRule,
  getNearbyActivities,
  getOverlappingActivities,
  getRouteForActivity,
  insertTimeSeries,
  pickOverrideWinner,
  type TimeSeriesPoint,
} from '../db/index.ts'
import { httpError } from '../http-error.ts'
import { firstActivityFeatures } from '../services/activity-features.ts'
import { readActivityFile } from '../services/activity-file-reader.ts'
import { listRunningActivities, startActivity, stopActivity } from '../services/activity-timers.ts'
import { importSlot, processImport } from '../services/import-slot.ts'
import {
  type AddActivityResult,
  addActivity,
  deleteActivity,
  mergeActivities,
  restoreActivity,
  updateActivity,
} from '../services/mutations.ts'
import {
  computeActivityDetailMetrics,
  dedupeCommentsForIds,
  getActivityFullDetail,
  getActivityNeighbors,
  getCommentsMap,
  getRecentActivities,
  parseActivityId,
  parseDataFilter,
  parseMetricsParam,
  queryActivities,
  queryActivityItemHistory,
  resolveActivityWindow,
  type SyncProvider,
} from '../services/queries/index.ts'
import { activitySegmentEfforts } from '../services/segments.ts'
import { getUserTimezone } from '../services/settings.ts'
import { compareSleep } from '../services/sleep-comparison.ts'
import { serializeActivityTrack } from '../services/tracks.ts'
import { importZero } from '../services/zero-import.ts'
import { type AnyMiddleware, type TypedRouter, typedRouter } from '../typed-router.ts'
import { receiveUpload } from '../upload.ts'
import { validateBody, validateQuery } from '../validation.ts'

type ActivityRow = Awaited<ReturnType<typeof getActivityById>> & {}

type AddedActivityAnswer =
  | { status: 200; body: AddActivityResponse }
  | {
      status: 400 | 409
      body: ActivityConflictError | { error?: string; success: false }
    }

/** The status and body `POST /activities` and `POST /activities/start` answer an add with. */
const addedActivityAnswer = (result: AddActivityResult): AddedActivityAnswer => {
  if (result.success) {
    return {
      body: {
        data: {
          activity_type: result.activity_type!,
          end_time: result.end_time,
          id: result.id!,
          start_time: result.start_time!,
          title: result.title,
        },
        success: true,
      },
      status: 200,
    }
  }
  const { error_code, ...refusal } = result
  if (error_code === 'activity_deleted') {
    return { body: { error: result.error ?? 'Activity deleted', error_code, success: false }, status: 409 }
  }
  return { body: { error: refusal.error, success: false }, status: 400 }
}

/** The route of the first of `ids` that has one: a merged activity's sources may be routed individually. */
const routeSummary = async (user: string, ids: string[]): Promise<ActivityRouteSummary | undefined> => {
  for (const id of ids) {
    const route = await getRouteForActivity(user, id)
    if (route) return { activity_count: route.activity_count, id: route.id, name: route.name }
  }
  return undefined
}

const RULE_REFERENCE_KEYS = ['rule_id', '_enriched_by', '_retyped_by', '_titled_by'] as const

/** Names of the deduction rules an activity's data points at, keyed by rule id. */
const resolveReferencedRules = async (
  user: string,
  data: Record<string, unknown> | undefined,
): Promise<Record<string, string> | undefined> => {
  const ruleIds = new Set(
    RULE_REFERENCE_KEYS.map((key) => data?.[key]).filter((id): id is string => typeof id === 'string'),
  )
  const referenced: Record<string, string> = {}
  for (const ruleId of ruleIds) {
    const rule = await getDeductionRule(user, ruleId)
    if (rule) referenced[ruleId] = rule.name
  }
  return Object.keys(referenced).length > 0 ? referenced : undefined
}

const buildMergedResponse = async (
  user: string,
  activity: NonNullable<ActivityRow>,
  activityMetrics: ActivityComputedMetrics,
) => {
  const overlapping = await getOverlappingActivities(user, activity)
  const hasMultipleSources = overlapping.length > 1

  const sourceRecords = hasMultipleSources
    ? overlapping.map((a) => {
        const data = a.data
        const dataOrigin = data?.dataOrigin
        return {
          activity_type: a.activity_type,
          data_origin: typeof dataOrigin === 'string' ? dataOrigin : undefined,
          end_time: a.end_time?.toISOString(),
          id: a.id!,
          source: a.source,
          start_time: a.start_time.toISOString(),
          title: a.title,
        }
      })
    : undefined

  const overrideWinner = pickOverrideWinner(overlapping)
  const blended = overrideWinner ? [overrideWinner] : overlapping

  const mergedStartTime = hasMultipleSources
    ? new Date(Math.min(...blended.map((a) => a.start_time.getTime()))).toISOString()
    : undefined
  const mergedEndTime = hasMultipleSources
    ? new Date(Math.max(...blended.map((a) => (a.end_time ?? a.start_time).getTime()))).toISOString()
    : undefined

  const sorted = [...blended].sort((a, b) => a.start_time.getTime() - b.start_time.getTime())
  const mergedTitle = overrideWinner
    ? overrideWinner.title
    : (sorted.find((a) => a.title)?.title ?? activity.title)
  const blendedData = blendGroupData(blended)
  const mergedData = overrideWinner
    ? overrideWinner.data
    : Object.keys(blendedData).length > 0
      ? blendedData
      : activity.data

  // For merged activities, recompute over the full merged time range — HR
  // zones, HRV, and summary metrics all need the wider window.
  let metrics = activityMetrics
  if (mergedStartTime && mergedEndTime) {
    metrics = await computeActivityDetailMetrics(user, {
      data: mergedData,
      end_time: new Date(mergedEndTime),
      start_time: new Date(mergedStartTime),
    })
  }

  // Collect user notes/comments across every merged source (deduped by id) so
  // the detail page's Notes row reflects the real note (#794).
  const commentLookupIds = overlapping.map((a) => a.id).filter((id): id is string => Boolean(id))
  const commentsMap = await getCommentsMap(user, 'activity', commentLookupIds)
  const comments = dedupeCommentsForIds(commentsMap, commentLookupIds)
  const sourceIds = [...new Set([activity.id!, ...commentLookupIds])]
  const [route, features, segmentEfforts] = await Promise.all([
    routeSummary(user, sourceIds),
    firstActivityFeatures(user, sourceIds),
    activitySegmentEfforts(user, sourceIds),
  ])

  return {
    ...metrics,
    activity_type: activity.activity_type,
    comments,
    data: mergedData,
    end_time: activity.end_time?.toISOString(),
    features,
    id: activity.id,
    merged_end_time: mergedEndTime,
    merged_start_time: mergedStartTime,
    override_target_ids: activity.override_target_ids,
    route,
    segment_efforts: segmentEfforts,
    source: activity.source,
    source_records: sourceRecords,
    start_time: activity.start_time.toISOString(),
    title: mergedTitle,
  }
}

export const createActivitiesRouter = (
  authMiddleware: AnyMiddleware,
  syncProvider?: SyncProvider,
  onActivityMutated?: ActivityNotifier,
  resyncActivityDetail?: (
    user: string,
    activityId: string,
    garminActivityId: number,
    activitySpan: ActivitySpan | null,
    activityStart: Date,
  ) => Promise<number>,
): TypedRouter => {
  const router = typedRouter()
  router.get<Record<string, never>, SleepComparisonResponse, unknown, SleepComparisonQuery>(
    '/sleep/comparison',
    authMiddleware,
    validateQuery(sleepComparisonQuerySchema),
    async (req, res) => {
      res.json({
        success: true,
        data: await compareSleep(req.user!, new Date(req.query.start), new Date(req.query.end)),
      })
    },
  )

  router.get<Record<string, never>, ActivitiesResponse, unknown, ActivitiesQuery>(
    '/activities',
    authMiddleware,
    validateQuery(activitiesQuerySchema),
    async (req, res) => {
      const {
        start,
        end,
        types: typesParam,
        exclude_types: excludeTypesParam,
        data_filter: dataFilterStr,
        deduction_rule_id: deductionRuleId,
        route_id: routeId,
        category,
      } = req.query
      const user = req.user!

      // When no types specified, query all activity types (not just those with definitions)
      let types = typesParam ? typesParam.split(',') : await getAllActivityTypeNames(user)

      if (excludeTypesParam) {
        const excludeSet = new Set(excludeTypesParam.split(','))
        types = types.filter((t) => !excludeSet.has(t))
      }

      const activities = await queryActivities(
        user,
        types,
        new Date(start),
        new Date(end),
        syncProvider,
        parseDataFilter(dataFilterStr),
        deductionRuleId,
        routeId,
        category,
      )
      res.json({ data: activities, success: true })
    },
  )

  router.get<Record<string, never>, RecentActivitiesResponse, unknown, RecentActivitiesQuery>(
    '/activities/recent',
    authMiddleware,
    validateQuery(recentActivitiesQuerySchema),
    async (req, res) => {
      const user = req.user!
      const { exclude_types, limit, lookback_days, manual_only, types, tz, window } = req.query
      const list = (value: string | undefined) => value?.split(',').filter((t) => t.length > 0)
      const data = await getRecentActivities(
        user,
        { exclude_types: list(exclude_types), limit, lookback_days, manual_only, types: list(types), window },
        { tz: tz ?? (await getUserTimezone(user)) },
      )
      res.json({ data, success: true })
    },
  )

  router.get<Record<string, never>, RunningActivitiesResponse>(
    '/activities/running',
    authMiddleware,
    async (req, res) => {
      res.json({ data: await listRunningActivities(req.user!), success: true })
    },
  )

  router.post<Record<string, never>, AddActivityResponse | ActivityConflictError, AddActivityBody>(
    '/activities',
    authMiddleware,
    validateBody(addActivityBodySchema),
    async (req, res) => {
      const { activity_type, start_time, end_time, id, title, notes, merge_span, data: bodyData } = req.body
      const user = req.user!

      const startDate = new Date(start_time)
      const endDate = end_time ? new Date(end_time) : undefined

      const result = await addActivity(
        user,
        {
          activity_type,
          data: bodyData,
          end_time: endDate,
          id,
          merge_span,
          notes,
          start_time: startDate,
          title,
        },
        onActivityMutated,
      )

      const { body, status } = addedActivityAnswer(result)
      res.status(status).json(body)
    },
  )

  router.post<Record<string, never>, AddActivityResponse | ActivityConflictError, StartActivityBody>(
    '/activities/start',
    authMiddleware,
    validateBody(startActivityBodySchema),
    async (req, res) => {
      const { activity_type, data, id, notes, start_time, timer_id, title } = req.body
      const result = await startActivity(
        req.user!,
        {
          activity_type,
          data,
          id,
          notes,
          start_time: start_time ? new Date(start_time) : undefined,
          timer_id,
          title,
        },
        onActivityMutated,
      )

      const { body, status } = addedActivityAnswer(result)
      res.status(status).json(body)
    },
  )

  const upload = multer({
    limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0, parts: 2 },
    storage: multer.memoryStorage(),
  })

  router.post<
    Record<string, never>,
    { success: boolean; error?: string; data?: Awaited<ReturnType<typeof importZero>> }
  >(
    '/activities/upload-zero',
    authMiddleware,
    importSlot,
    receiveUpload(upload.single('zero_file')),
    processImport(async (req, res) => {
      if (!req.file) throw httpError(400, 'Choose a Zero export')
      const parsed = await readActivityFile('zero', req.file.buffer).catch(() => {
        throw httpError(400, 'Unable to read Zero export within import limits')
      })
      if (req.aborted || res.destroyed) return
      const data = await importZero(req.user!, parsed, onActivityMutated)
      res.json({ success: true, data })
    }),
  )

  router.post<
    Record<string, never>,
    { success: boolean; data?: AddActivityResponse['data'] | AddActivityResponse['data'][]; error?: string }
  >(
    '/activities/upload-fit',
    authMiddleware,
    importSlot,
    receiveUpload(upload.single('fit_file')),
    processImport(async (req, res) => {
      const user = req.user!
      const file = req.file

      if (!file) {
        res.status(400).json({ error: 'No file uploaded', success: false })
        return
      }

      let fitActivities
      try {
        fitActivities = await readActivityFile('fit', file.buffer)
      } catch {
        throw httpError(400, 'Unable to read FIT file within import limits')
      }

      if (req.aborted || res.destroyed) return
      const results: AddActivityResponse['data'][] = []

      for (const fitAct of fitActivities) {
        const result = await addActivity(
          user,
          {
            activity_type: fitAct.activity_type,
            data: fitAct.data,
            end_time: fitAct.end_time,
            notes: fitAct.notes,
            start_time: fitAct.start_time,
            title: fitAct.title,
          },
          onActivityMutated,
        )

        if (!result.success) {
          res.status(400).json({ error: result.error, success: false })
          return
        }

        if (fitAct.timeSeries.length > 0 && result.id) {
          const points: TimeSeriesPoint[] = fitAct.timeSeries.map((ts) => ({
            metric: ts.metric,
            source: 'aurboda' as const,
            time: ts.time,
            value: ts.value,
          }))
          await insertTimeSeries(user, points)
        }

        results.push({
          activity_type: fitAct.activity_type,
          end_time: fitAct.end_time.toISOString(),
          id: result.id!,
          start_time: fitAct.start_time.toISOString(),
          title: fitAct.title,
        })
      }

      res.json({
        data: results.length === 1 ? results[0] : results,
        success: true,
      })
    }),
  )

  router.post<Record<string, never>, MergeActivitiesResponse, MergeActivitiesBody>(
    '/activities/merge',
    authMiddleware,
    validateBody(mergeActivitiesBodySchema),
    async (req, res) => {
      const { activity_ids, title, notes } = req.body
      const user = req.user!

      const result = await mergeActivities(user, { activity_ids, notes, title }, undefined, onActivityMutated)

      if (!result.success) {
        return res.status(400).json({ error: result.error, success: false })
      }

      res.json({
        data: {
          activity_type: result.activity_type!,
          end_time: result.end_time,
          id: result.id,
          source: 'aurboda',
          start_time: result.start_time!,
          title: result.title,
        },
        success: true,
      })
    },
  )

  router.get<{ id: string }, NearbyActivitiesResponse>(
    '/activities/:id/nearby',
    authMiddleware,
    async (req, res) => {
      const { id } = req.params
      const user = req.user!
      const hours = Number(req.query.hours) || 6

      const activity = await getActivityById(user, id)
      if (!activity) {
        return res.status(404).json({ data: [], error: 'Activity not found', success: false })
      }

      const nearby = await getNearbyActivities(
        user,
        id,
        activity.activity_type,
        activity.start_time,
        activity.end_time,
        hours,
      )

      res.json({
        data: nearby.map((a) => ({
          activity_type: a.activity_type,
          data: a.data,
          end_time: a.end_time?.toISOString(),
          id: a.id,
          source: a.source,
          start_time: a.start_time.toISOString(),
          title: a.title,
        })),
        success: true,
      })
    },
  )

  router.get<{ id: string }, ActivityNeighborsResponse, unknown, ActivityNeighborsQuery>(
    '/activities/:id/neighbors',
    authMiddleware,
    validateQuery(activityNeighborsQuerySchema),
    async (req, res) => {
      const neighbors = await getActivityNeighbors(req.user!, req.params.id, req.query.same_field)
      if (!neighbors) return res.status(404).json({ error: 'Activity not found', success: false })
      res.json({ data: neighbors, success: true })
    },
  )

  router.get<{ id: string }, ActivityItemHistoryResponse, unknown, ActivityItemHistoryQuery>(
    '/activities/:id/item-history',
    authMiddleware,
    validateQuery(activityItemHistoryQuerySchema),
    async (req, res) => {
      const history = await queryActivityItemHistory(req.user!, req.params.id, req.query.field)
      if (!history) return res.status(404).json({ error: 'Activity not found', success: false })
      res.json({ data: history, success: true })
    },
  )

  router.delete<{ id: string }, DeleteActivityResponse>(
    '/activities/:id',
    authMiddleware,
    async (req, res) => {
      const { id } = req.params
      const user = req.user!

      const result = await deleteActivity(user, id)

      if (!result.success) {
        return res.status(404).json({ error: 'Activity not found', success: false })
      }

      res.json({ success: true })
    },
  )

  router.patch<{ id: string }, UpdateActivityResponse, UpdateActivityBody>(
    '/activities/:id',
    authMiddleware,
    validateBody(updateActivityBodySchema),
    async (req, res) => {
      const { id } = req.params
      const {
        activity_type,
        start_time,
        end_time,
        title,
        notes,
        data: bodyData,
        override_target_ids,
      } = req.body
      const user = req.user!

      const result = await updateActivity(
        user,
        id,
        {
          activity_type,
          data: bodyData,
          end_time: end_time === null ? null : end_time ? new Date(end_time) : undefined,
          notes,
          override_target_ids,
          start_time: start_time ? new Date(start_time) : undefined,
          title,
        },
        onActivityMutated,
      )

      if (!result.success) {
        const status = result.error === 'Activity not found' ? 404 : 400
        return res.status(status).json({ error: result.error, success: false })
      }

      res.json({
        data: {
          activity_type: result.activity_type!,
          end_time: result.end_time ?? undefined,
          id: result.id!,
          start_time: result.start_time!,
          title: result.title,
        },
        success: true,
      })
    },
  )

  // Supports merged: prefix -- merged:<uuid> returns merged view, plain uuid returns raw activity
  router.get<{ id: string }, ActivityDetailResponse>('/activities/:id', authMiddleware, async (req, res) => {
    const rawId = req.params.id
    const user = req.user!

    const isMerged = rawId.startsWith('merged:')
    const realId = isMerged ? rawId.slice('merged:'.length) : rawId

    const activity = await getActivityById(user, realId, true)
    if (!activity) {
      return res.status(404).json({ error: 'Activity not found', success: false })
    }

    const activityMetrics = await computeActivityDetailMetrics(user, activity)

    if (isMerged && !activity.deleted_at) {
      const data = await buildMergedResponse(user, activity, activityMetrics)
      return res.json({
        data,
        referenced_rules: await resolveReferencedRules(user, data.data),
        success: true,
      })
    }

    // Attach user notes/comments so the detail page's Notes row and edit-mode
    // notes textarea reflect the real note (#794).
    const commentsMap = await getCommentsMap(user, 'activity', [realId])
    const route = activity.deleted_at ? undefined : await routeSummary(user, [realId])
    const trackOwnerIds = [realId, ...(activity.override_target_ids ?? [])]
    const features = activity.deleted_at ? undefined : await firstActivityFeatures(user, trackOwnerIds)
    const segmentEfforts = activity.deleted_at ? undefined : await activitySegmentEfforts(user, trackOwnerIds)

    res.json({
      data: {
        ...activityMetrics,
        activity_type: activity.activity_type,
        comments: commentsMap.get(realId) ?? [],
        data: activity.data,
        deleted_at: activity.deleted_at?.toISOString(),
        end_time: activity.end_time?.toISOString(),
        features,
        id: activity.id,
        override_target_ids: activity.override_target_ids,
        route,
        segment_efforts: segmentEfforts,
        source: activity.source,
        start_time: activity.start_time.toISOString(),
        title: activity.title,
      },
      referenced_rules: await resolveReferencedRules(user, activity.data),
      success: true,
    })
  })

  router.get<{ id: string }, ActivityFullDetailResponse, unknown, ActivityFullDetailQuery>(
    '/activities/:id/full',
    authMiddleware,
    validateQuery(activityFullDetailQuerySchema),
    async (req, res) => {
      const user = req.user!
      const { id, isMerged } = parseActivityId(req.params.id)
      const { metrics, include_gps } = req.query

      const activity = await getActivityById(user, id, true)
      if (!activity) {
        return res.status(404).json({ error: 'Activity not found', success: false })
      }

      const window = await resolveActivityWindow(user, activity, isMerged)
      const trackOwnerIds = [id, ...(activity.override_target_ids ?? [])]
      const [activityMetrics, fullDetail, features, segmentEfforts] = await Promise.all([
        computeActivityDetailMetrics(user, window),
        getActivityFullDetail(
          user,
          { ...window, id },
          {
            includeGps: include_gps,
            metrics: parseMetricsParam(metrics),
          },
        ),
        firstActivityFeatures(user, trackOwnerIds),
        activitySegmentEfforts(user, trackOwnerIds),
      ])

      res.json({
        data: {
          ...activityMetrics,
          ...fullDetail,
          activity_type: activity.activity_type,
          data: window.data,
          deleted_at: activity.deleted_at?.toISOString(),
          end_time: activity.end_time?.toISOString(),
          features,
          id: activity.id,
          override_target_ids: activity.override_target_ids,
          segment_efforts: segmentEfforts,
          source: activity.source,
          start_time: activity.start_time.toISOString(),
          title: activity.title,
        },
        success: true,
      })
    },
  )

  router.get<{ id: string }, ActivityTrackResponse>(
    '/activities/:id/track',
    authMiddleware,
    async (req, res) => {
      const { id } = parseActivityId(req.params.id)
      const track = await getActivityTrack(req.user!, id)
      if (!track) {
        return res.status(404).json({ error: 'No track for activity', success: false })
      }
      res.json({ data: serializeActivityTrack(track), success: true })
    },
  )

  router.post<{ id: string }, { success: boolean; error?: string }>(
    '/activities/:id/restore',
    authMiddleware,
    async (req, res) => {
      const { id } = req.params
      const user = req.user!

      const result = await restoreActivity(user, id)
      if (!result.success) {
        return res.status(404).json({ error: 'Activity not found or not deleted', success: false })
      }

      res.json({ success: true })
    },
  )

  router.post<{ id: string }, UpdateActivityResponse | ActivityConflictError, StopActivityBody>(
    '/activities/:id/stop',
    authMiddleware,
    validateBody(stopActivityBodySchema),
    async (req, res) => {
      if (!z.uuid().safeParse(req.params.id).success) {
        return res.status(404).json({ error: 'Activity not found', success: false })
      }
      const { data, end_time } = req.body
      const result = await stopActivity(
        req.user!,
        req.params.id,
        { data, end_time: end_time ? new Date(end_time) : undefined },
        onActivityMutated,
      )

      if (result.success) return res.json({ data: result.activity, success: true })
      if (result.error_code) {
        return res
          .status(result.status)
          .json({ error: result.error, error_code: result.error_code, success: false })
      }
      res.status(result.status).json({ error: result.error, success: false })
    },
  )

  router.post<{ id: string }, ResyncActivityDetailResponse>(
    '/activities/:id/resync-detail',
    authMiddleware,
    async (req, res) => {
      const user = req.user!
      const { id } = req.params

      if (!resyncActivityDetail) {
        res.status(501).json({ points: 0, success: false, error: 'Garmin sync not configured' })
        return
      }

      const activity = await getActivityById(user, id)
      if (!activity) {
        res.status(404).json({ points: 0, success: false, error: 'Activity not found' })
        return
      }

      const getData = (a: { data?: Record<string, unknown> }): number | undefined => {
        const garminId = a.data?.garmin_activity_id
        return typeof garminId === 'number' ? garminId : undefined
      }

      let garminActivityId = getData(activity)
      let garminSourceId = activity.id!
      let garminSource = activity

      if (!garminActivityId) {
        const overlapping = await getOverlappingActivities(user, activity)
        for (const src of overlapping) {
          const gid = getData(src)
          if (gid) {
            garminActivityId = gid
            garminSourceId = src.id!
            garminSource = src
            break
          }
        }
      }

      if (!garminActivityId) {
        res.status(400).json({
          points: 0,
          success: false,
          error: 'No Garmin activity ID found in activity or its merged sources',
        })
        return
      }

      // Span of the row that supplied the Garmin id — for a merged activity that
      // is the Garmin source, not the merge wrapper. Null without an end_time,
      // so the track's own range is used rather than a start-only span.
      const points = await resyncActivityDetail(
        user,
        garminSourceId,
        garminActivityId,
        garminSource.end_time ? { end: garminSource.end_time, start: garminSource.start_time } : null,
        garminSource.start_time,
      )
      res.json({ points, success: true })
    },
  )

  return router
}
