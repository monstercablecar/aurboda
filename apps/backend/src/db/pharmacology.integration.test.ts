import { updateAdministrationBodySchema } from '@aurboda/api-spec'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { pharmacologyTables } from '../schema/pharmacology.ts'
import { getTimeline, getToday } from '../services/pharmacology.ts'
import { cleanTestDb, getTestUser, startTestDb, stopTestDb } from '../test/db-test-helper.ts'
import { query } from './connection.ts'
import {
  confirmRegimenItems,
  correctRegimenConfirmation,
  createAdministration,
  createAssessment,
  createContextEvent,
  createContextEventType,
  createQuestionnaire,
  createRegimen,
  createSubstance,
  createTreatmentSession,
  createTreatmentType,
  exportPharmacology,
  getAssessment,
  listAdministrations,
  listRegimenConfirmation,
  listTreatmentTypes,
  getTreatmentSession,
  listQuestionnaires,
  updateAdministration,
  updateContextEvent,
  updateQuestionnaire,
  updateSubstance,
} from './pharmacology.ts'

const TIMEOUT = 120_000
const substance = (display_name: string, dose_unit = 'mg') => ({
  display_name,
  category: 'supplement' as const,
  dose_unit,
  status: 'active' as const,
  tags: [],
  favorite: false,
})

describe('pharmacology database and service integration', () => {
  beforeAll(startTestDb, TIMEOUT)
  afterAll(stopTestDb)
  beforeEach(cleanTestDb)

  test('atomically records one outcome when two yesterday prompts submit the same item', async () => {
    const user = getTestUser()
    const alpha = await createSubstance(user, substance('Concurrent dose'))
    const regimen = await createRegimen(user, {
      name: 'Concurrent stack',
      schedule: { type: 'daily' },
      status: 'active',
      sort_order: 0,
      reminder: { enabled: false, minutes_before: [] },
      items: [{ substance_id: alpha.id, dose: 10, dose_unit: 'mg', sort_order: 0, paused: false }],
    })
    const input = {
      administered_at: '2026-11-09T15:00:00Z',
      occurrence_date: '2026-11-09',
      timezone: 'America/Denver',
      idempotency_key: 'yesterday-log',
      items: [
        {
          item_id: regimen.items[0].id,
          dose: 10,
          dose_unit: 'mg',
          status: 'taken' as const,
          side_effects: [],
        },
      ],
    }
    const missed = {
      ...input,
      idempotency_key: 'yesterday-missed',
      items: [{ item_id: regimen.items[0].id, status: 'skipped' as const, side_effects: [] }],
    }
    const [takenEvents, missedEvents] = await Promise.all([
      confirmRegimenItems(user, regimen.id, input),
      confirmRegimenItems(user, regimen.id, missed),
    ])
    expect([takenEvents?.length, missedEvents?.length].sort()).toEqual([0, 1])
    const winner = takenEvents?.length ? input : missed
    expect(await confirmRegimenItems(user, regimen.id, winner)).toEqual(
      takenEvents?.length ? takenEvents : missedEvents,
    )
    expect(await listAdministrations(user)).toHaveLength(1)

    // Ordinary confirmations can still record another actual administration on the same day.
    await confirmRegimenItems(user, regimen.id, {
      ...input,
      occurrence_date: undefined,
      idempotency_key: 'another-dose',
    })
    expect(await listAdministrations(user)).toHaveLength(2)
  })

  test('guards the preceding evening after a bedtime outcome recorded past midnight', async () => {
    const user = getTestUser()
    const alpha = await createSubstance(user, substance('Bedtime dose'))
    const regimen = await createRegimen(user, {
      name: 'Bedtime guard',
      schedule: { type: 'daily' },
      status: 'active',
      sort_order: 0,
      reminder: { enabled: false, minutes_before: [] },
      items: [
        {
          substance_id: alpha.id,
          dose: 10,
          dose_unit: 'mg',
          scheduled_local_time: '22:00',
          sort_order: 0,
          paused: false,
        },
      ],
    })
    const input = {
      administered_at: '2026-11-10T08:15:00Z',
      timezone: 'America/Denver',
      idempotency_key: 'bedtime',
      items: [
        {
          item_id: regimen.items[0].id,
          dose: 10,
          dose_unit: 'mg',
          status: 'taken' as const,
          side_effects: [],
        },
      ],
    }
    const original = await confirmRegimenItems(user, regimen.id, input)
    const yesterday = { ...input, occurrence_date: '2026-11-09', idempotency_key: 'yesterday' }
    expect(await confirmRegimenItems(user, regimen.id, yesterday)).toEqual([])
    await expect(
      confirmRegimenItems(user, regimen.id, { ...yesterday, occurrence_date: '2026-11-10' }),
    ).rejects.toThrow('Choose a time that belongs to the scheduled regimen day.')
    expect(await listAdministrations(user)).toEqual(original)
  })

  test('seeds chamomile and meditation ahead of ketamine without duplicating defaults', async () => {
    const user = getTestUser()
    await query(user, pharmacologyTables.treatment_types_seed)
    const first = await listTreatmentTypes(user)
    expect(first.map((type) => type.key)).toEqual(['chamomile', 'meditation', 'ketamine'])
    expect(first.slice(0, 2).every((type) => type.default_follow_up_hours.length === 0)).toBe(true)
    expect(first[2].default_follow_up_hours).toEqual([24, 48, 72, 168])
    await query(user, pharmacologyTables.treatment_types_seed)
    expect(await listTreatmentTypes(user)).toEqual(first)
  })

  test('adds optional mood ratings to daily check-ins and preserves responses and later customizations', async () => {
    const user = getTestUser()
    const morning = await createQuestionnaire(user, {
      stable_key: 'morning',
      display_name: 'My morning check-in',
      moment: 'morning',
      enabled: true,
      questions: [
        {
          stable_key: 'my_notes',
          prompt: 'Morning thoughts',
          response_type: 'long_text',
          required: false,
          enabled: true,
          sort_order: 10,
          anchors: {},
          config: {},
        },
      ],
    })
    const first = morning.questions[0]
    const assessment = await createAssessment(user, {
      template_id: morning.id,
      assessed_at: '2026-11-09T15:00:00Z',
      timezone: 'UTC',
      responses: [{ question_id: first.id, question_version: first.version, value: 'Prior answer' }],
    })
    const seed = async () => {
      await query(user, pharmacologyTables.questionnaire_templates_seed)
      await query(user, pharmacologyTables.assessment_questions_seed)
      await query(user, pharmacologyTables.assessment_question_versions_seed)
    }

    await seed()
    const templates = await listQuestionnaires(user)
    for (const moment of ['morning', 'midday', 'evening']) {
      const daily = templates.find((template) => template.stable_key === moment)!
      const mood = daily.questions.filter((question) => question.stable_key === 'mood_rating')
      expect(mood).toHaveLength(1)
      expect(mood[0]).toMatchObject({
        config: { min: 0, max: 10, step: 1 },
        enabled: true,
        prompt: 'Mood',
        required: false,
        response_type: 'likert',
      })
    }
    const seededMorning = templates.find((template) => template.id === morning.id)!
    expect(seededMorning.display_name).toBe(morning.display_name)
    expect(seededMorning.questions.find((question) => question.id === first.id)).toEqual(first)
    const mood = seededMorning.questions.find((question) => question.stable_key === 'mood_rating')!
    const zero = await createAssessment(user, {
      template_id: morning.id,
      assessed_at: '2026-11-10T15:00:00Z',
      timezone: 'UTC',
      responses: [
        { question_id: mood.id, question_version: mood.version, value: 0 },
        ...seededMorning.questions
          .filter((question) => question.enabled && question.required)
          .map((question) => ({ question_id: question.id, question_version: question.version, value: 3 })),
      ],
    })
    const edited = await updateQuestionnaire(user, morning.id, {
      questions: seededMorning.questions.map((question) =>
        question.id === mood.id ? { ...question, enabled: false, prompt: 'Morning mood' } : question,
      ),
    })

    await seed()
    expect((await listQuestionnaires(user)).find((template) => template.id === morning.id)).toEqual(edited)
    expect(await getAssessment(user, assessment.id)).toEqual(assessment)
    expect((await getAssessment(user, zero.id))?.responses[0]).toMatchObject({
      question_prompt: 'Mood',
      value: 0,
    })
  })

  test('upgrades existing catalogs while preserving customized types, questionnaires and session facts', async () => {
    const user = getTestUser()
    const ketamine = await createTreatmentType(user, {
      key: 'ketamine',
      display_name: 'My existing treatment',
      category: 'medicine_assisted_treatment',
      active: true,
      default_follow_up_hours: [12],
    })
    const chamomile = await createTreatmentType(user, {
      key: 'chamomile',
      display_name: 'My tea time',
      category: 'custom',
      active: false,
      default_follow_up_hours: [2],
    })
    const custom = await createTreatmentType(user, {
      key: 'custom',
      display_name: 'Custom session',
      category: 'custom',
      active: true,
      default_follow_up_hours: [],
    })
    const saved = await createTreatmentSession(user, {
      treatment_type_id: ketamine.id,
      actual_start: '2026-11-09T21:00:00Z',
      timezone: 'UTC',
      status: 'completed',
      adverse_events: [],
      metadata: {},
      follow_up_hours: [12],
    })
    const existing = await createQuestionnaire(user, {
      stable_key: 'ketamine_pre_session',
      display_name: 'My preparation',
      moment: 'pre_treatment',
      enabled: false,
      questions: [
        {
          stable_key: 'intention',
          prompt: 'My original question',
          response_type: 'long_text',
          required: false,
          enabled: true,
          sort_order: 10,
          anchors: {},
          config: {},
        },
      ],
    })
    const answer = await createAssessment(user, {
      template_id: existing.id,
      treatment_session_id: saved.id,
      stage: 'pre_session',
      assessed_at: '2026-11-09T20:00:00Z',
      timezone: 'UTC',
      responses: [
        {
          question_id: existing.questions[0].id,
          question_version: existing.questions[0].version,
          value: 'An existing reflection',
        },
      ],
    })
    const seed = async () => {
      for (const key of [
        'treatment_types_seed',
        'questionnaire_templates_seed',
        'assessment_questions_seed',
        'assessment_question_versions_seed',
      ]) {
        await query(user, pharmacologyTables[key])
      }
    }
    await seed()
    const types = await listTreatmentTypes(user)
    expect(types.map((type) => type.key)).toEqual(['meditation', 'custom', 'ketamine', 'chamomile'])
    expect(types.find((type) => type.id === ketamine.id)).toEqual(ketamine)
    expect(types.find((type) => type.id === chamomile.id)).toEqual(chamomile)
    expect(types.find((type) => type.id === custom.id)).toEqual(custom)
    expect(await getTreatmentSession(user, saved.id)).toEqual(saved)
    const templates = await listQuestionnaires(user)
    const original = templates.find((template) => template.id === existing.id)!
    expect(original).toMatchObject({ display_name: 'My preparation', enabled: false })
    expect(original.questions.find((question) => question.id === existing.questions[0].id)).toEqual(
      existing.questions[0],
    )
    const neutral = templates.filter((template) =>
      ['session_preparation', 'session_reflection', 'session_follow_up'].includes(template.stable_key),
    )
    expect(neutral).toHaveLength(3)
    expect(neutral.flatMap((template) => template.questions)).toHaveLength(5)
    expect(
      neutral
        .flatMap((template) => template.questions)
        .every(
          (question) => !question.required && question.response_type === 'long_text' && !question.metric_name,
        ),
    ).toBe(true)
    const preparationIndex = templates.findIndex((template) => template.stable_key === 'session_preparation')
    expect(preparationIndex).toBeLessThan(
      templates.findIndex((template) => template.stable_key === 'ketamine_pre_session'),
    )
    const snapshots = await query(
      user,
      'SELECT question_id FROM assessment_question_versions WHERE question_id = ANY($1::uuid[])',
      [neutral.flatMap((template) => template.questions.map((question) => question.id))],
    )
    expect(snapshots.rows).toHaveLength(5)
    const priorAnswer = await query(user, 'SELECT value FROM assessment_responses WHERE assessment_id = $1', [
      answer.id,
    ])
    expect(priorAnswer.rows[0].value).toBe('An existing reflection')
    await seed()
    expect(await listTreatmentTypes(user)).toEqual(types)
    expect(await listQuestionnaires(user)).toEqual(templates)
    expect(await getTreatmentSession(user, saved.id)).toEqual(saved)
  })

  test('completes only the previous bedtime while preserving the actual dose, history, and exposure day', async () => {
    const user = getTestUser()
    const alpha = await createSubstance(user, substance('Synthetic bedtime'))
    const regimen = await createRegimen(user, {
      name: 'Synthetic bedtime stack',
      schedule: { type: 'daily' },
      status: 'active',
      sort_order: 0,
      reminder: { enabled: false, minutes_before: [] },
      items: [
        {
          substance_id: alpha.id,
          dose: 10,
          dose_unit: 'mg',
          scheduled_local_time: '22:00',
          sort_order: 0,
          paused: false,
        },
      ],
    })
    const input = {
      administered_at: '2026-11-13T08:15:00Z',
      scheduled_at: '2026-11-14T05:00:00Z',
      timezone: 'America/Denver',
      idempotency_key: 'synthetic-bedtime',
      items: [{ item_id: regimen.items[0].id, status: 'taken' as const, side_effects: [] }],
    }
    const events = await confirmRegimenItems(user, regimen.id, input)
    expect(events![0].administered_at).toBe('2026-11-13T08:15:00.000Z')
    expect(await confirmRegimenItems(user, regimen.id, input)).toEqual(events)
    const prior = await getToday(user, 'America/Denver', '2026-11-12')
    const current = await getToday(user, 'America/Denver', '2026-11-13')
    expect(prior.due_regimens[0].state).toBe('confirmed')
    expect(current.due_regimens[0].confirmed_item_ids).toEqual([])
    expect(prior.recent_administrations).toEqual([])
    expect(current.recent_administrations).toEqual(events)
    const projections = await query(
      user,
      "SELECT time, value FROM time_series WHERE source='pharmacology' AND metric=$1 AND deleted_at IS NULL",
      [`pharmacology_${alpha.analysis_key}_taken`],
    )
    expect(projections.rows).toHaveLength(1)
    expect(projections.rows[0].time.toISOString()).toBe('2026-11-13T07:00:00.000Z')
    expect((await exportPharmacology(user)).administration_events[0]).toMatchObject({
      administered_at: new Date(events![0].administered_at),
    })
    await updateAdministration(user, events![0].id, {
      status: 'entered_in_error',
      correction_reason: 'Synthetic reversal',
    })
    expect((await getToday(user, 'America/Denver', '2026-11-12')).due_regimens[0].confirmed_item_ids).toEqual(
      [],
    )
  })

  test('corrects one recorded confirmation while preserving separate occurrences, PRNs, and history', async () => {
    const user = getTestUser()
    const alpha = await createSubstance(user, {
      ...substance('Synthetic correction A'),
      analysis_key: 'reg_alpha',
    })
    const beta = await createSubstance(user, {
      ...substance('Synthetic correction B'),
      analysis_key: 'reg_beta',
    })
    const similar = await createSubstance(user, {
      ...substance('Synthetic correction C'),
      analysis_key: 'reg_alpha_x',
    })
    const regimen = await createRegimen(user, {
      name: 'Synthetic correction stack',
      schedule: { type: 'daily' },
      status: 'active',
      sort_order: 0,
      reminder: { enabled: false, minutes_before: [] },
      items: [alpha, beta].map((item, sort_order) => ({
        substance_id: item.id,
        dose: 10 + sort_order,
        dose_unit: 'mg',
        sort_order,
        paused: false,
      })),
    })
    const input = {
      administered_at: '2026-11-09T22:00:00Z',
      scheduled_at: '2026-11-09T23:00:00Z',
      timezone: 'UTC',
      idempotency_key: 'regimen:historical%_request',
      items: regimen.items.map((item) => ({
        item_id: item.id,
        dose: item.dose,
        dose_unit: item.dose_unit,
        status: 'taken' as const,
        side_effects: ['existing observation'],
      })),
    }
    const group = (await confirmRegimenItems(user, regimen.id, input))!
    const separate = (await confirmRegimenItems(user, regimen.id, {
      ...input,
      idempotency_key: 'regimen:historicalZZrequest',
    }))!
    const prn = await createAdministration(user, {
      administered_at: input.administered_at,
      dose: 3,
      dose_unit: 'mg',
      source: 'prn',
      status: 'taken',
      substance_id: alpha.id,
      timezone: 'UTC',
      side_effects: [],
    })
    const unrelatedPrn = await createAdministration(user, {
      administered_at: input.administered_at,
      dose: 2,
      dose_unit: 'mg',
      source: 'prn',
      status: 'taken',
      substance_id: similar.id,
      timezone: 'UTC',
      side_effects: [],
    })
    // Reproduce the older PATCH default that changed an otherwise valid confirmation's provenance.
    await updateAdministration(user, group[1].id, { source: 'manual', side_effects: [] })
    expect(await listRegimenConfirmation(user, prn.id)).toEqual([])
    expect((await listRegimenConfirmation(user, group[0].id)).map((event) => event.id).sort()).toEqual(
      group.map((event) => event.id).sort(),
    )

    const administered_at = '2026-11-08T08:15:00.000Z'
    const corrected = await correctRegimenConfirmation(user, group[1].id, { administered_at })
    expect(corrected).toHaveLength(2)
    for (const event of corrected) {
      const prior = group.find((entry) => entry.id === event.id)!
      expect(event).toMatchObject({
        administered_at,
        scheduled_at: prior.scheduled_at,
        regimen_item_id: prior.regimen_item_id,
        dose: prior.dose,
        status: prior.status,
      })
    }
    expect(await correctRegimenConfirmation(user, group[0].id, { administered_at })).toEqual(corrected)
    expect((await getToday(user, 'UTC', '2026-11-08')).due_regimens[0].state).toBe('confirmed')
    expect((await getToday(user, 'UTC', '2026-11-09')).due_regimens[0].state).toBe('confirmed')

    await expect(
      updateAdministration(user, group[0].id, updateAdministrationBodySchema.parse({ dose: null })),
    ).rejects.toThrow('positive dose')
    const individual = await updateAdministration(
      user,
      group[0].id,
      updateAdministrationBodySchema.parse({ dose: 20 }),
    )
    expect(individual).toMatchObject({
      dose: 20,
      source: 'regimen_confirmation',
      side_effects: ['existing observation'],
    })
    const removed = await correctRegimenConfirmation(user, group[1].id, {
      correction_reason: 'Wrong stack',
      status: 'entered_in_error',
    })
    expect(removed.map((event) => event.status)).toEqual(['entered_in_error', 'entered_in_error'])
    expect((await getToday(user, 'UTC', '2026-11-08')).due_regimens[0].confirmed_item_ids).toEqual([])
    expect((await getToday(user, 'UTC', '2026-11-09')).due_regimens[0].state).toBe('confirmed')
    const current = await listAdministrations(user)
    expect(current).toEqual(expect.arrayContaining([prn, unrelatedPrn, ...separate]))
    const revisions = await query(
      user,
      'SELECT action, reason, snapshot FROM administration_event_revisions WHERE administration_event_id = $1 ORDER BY revision',
      [group[0].id],
    )
    expect(revisions.rows).toEqual([
      { action: 'corrected', reason: null, snapshot: group[0] },
      { action: 'corrected', reason: null, snapshot: corrected.find((event) => event.id === group[0].id) },
      { action: 'entered_in_error', reason: 'Wrong stack', snapshot: individual },
    ])
    const projection = await query(
      user,
      "SELECT time, value FROM time_series WHERE source='pharmacology' AND metric=$1 AND deleted_at IS NULL ORDER BY time",
      [`pharmacology_${alpha.analysis_key}_dose_mg`],
    )
    expect(projection.rows.map((row) => [row.time.toISOString(), Number(row.value)])).toEqual([
      ['2026-11-09T00:00:00.000Z', group[0].dose! + prn.dose!],
    ])
    const unaffected = await query(
      user,
      "SELECT value FROM time_series WHERE source='pharmacology' AND metric=$1 AND deleted_at IS NULL",
      [`pharmacology_${similar.analysis_key}_dose_mg`],
    )
    expect(unaffected.rows.map((row) => Number(row.value))).toEqual([2])
    expect(await listRegimenConfirmation(user, group[0].id)).toEqual([])

    const additional = (await confirmRegimenItems(user, regimen.id, {
      ...input,
      idempotency_key: 'another-confirmation',
    }))!
    const newTime = { administered_at: '2026-11-10T10:00:00.000Z' }
    await Promise.all([
      correctRegimenConfirmation(user, separate[0].id, newTime),
      correctRegimenConfirmation(user, additional[0].id, newTime),
    ])
    const concurrentProjection = await query(
      user,
      "SELECT value FROM time_series WHERE source='pharmacology' AND metric=$1 AND time=$2 AND deleted_at IS NULL",
      [`pharmacology_${alpha.analysis_key}_dose_mg`, '2026-11-10T00:00:00Z'],
    )
    expect(concurrentProjection.rows.map((row) => Number(row.value))).toEqual([20])
  })

  test('preserves facts, handles partial/idempotent confirmation, corrections, projections, assessments, timeline, and export', async () => {
    const user = getTestUser()
    const [alpha, beta, gamma, delta] = await Promise.all([
      createSubstance(user, substance('Synthetic Alpha')),
      createSubstance(user, substance('Synthetic Beta')),
      createSubstance(user, substance('Synthetic Gamma')),
      createSubstance(user, substance('Synthetic Delta', 'mL')),
    ])
    const changed = await updateSubstance(user, alpha.id, {
      default_dose: 25,
      change_reason: 'synthetic update',
    })
    expect(changed?.version).toBe(2)

    const regimen = await createRegimen(user, {
      name: 'Morning Stack',
      schedule: { type: 'daily' },
      status: 'active',
      sort_order: 0,
      reminder: { enabled: false, minutes_before: [] },
      items: [alpha, beta, gamma].map((item, sort_order) => ({
        substance_id: item.id,
        dose: 10 + sort_order,
        dose_unit: 'mg',
        sort_order,
        paused: false,
      })),
    })
    const confirmation = {
      administered_at: '2026-11-09T15:00:00Z',
      timezone: 'America/Denver',
      idempotency_key: 'morning-2026-11-09',
      items: regimen.items.slice(0, 2).map((item) => ({
        item_id: item.id,
        dose: item.dose,
        dose_unit: item.dose_unit,
        status: 'taken' as const,
        side_effects: [],
      })),
    }
    const first = await confirmRegimenItems(user, regimen.id, confirmation)
    const retry = await confirmRegimenItems(user, regimen.id, confirmation)
    expect(first).toHaveLength(2)
    expect(retry?.map((event) => event.id)).toEqual(first?.map((event) => event.id))
    expect(await listAdministrations(user)).toHaveLength(2)
    expect(
      (await listAdministrations(user)).some((event) => event.regimen_item_id === regimen.items[2].id),
    ).toBe(false)

    const repeated = await createAdministration(user, {
      substance_id: alpha.id,
      administered_at: '2026-11-09T18:00:00Z',
      timezone: 'America/Denver',
      dose: 5,
      dose_unit: 'mg',
      status: 'taken',
      source: 'manual',
      side_effects: [],
      idempotency_key: 'repeat-alpha',
    })
    expect(repeated.substance_id).toBe(alpha.id)
    const corrected = await updateAdministration(user, first![0].id, {
      administered_at: '2026-11-10T15:00:00Z',
      dose: 20,
      correction_reason: 'synthetic correction',
    })
    expect(corrected?.dose).toBe(20)
    const revisions = await query(
      user,
      `SELECT * FROM administration_event_revisions WHERE administration_event_id=$1`,
      [first![0].id],
    )
    expect(revisions.rows).toHaveLength(1)
    const projections = await query(
      user,
      `SELECT metric,value,deleted_at FROM time_series WHERE source='pharmacology' AND metric LIKE $1 ORDER BY time,metric`,
      ['pharmacology_synthetic_alpha%'],
    )
    expect(projections.rows.some((row) => row.deleted_at == null && Number(row.value) === 20)).toBe(true)

    await createAdministration(user, {
      substance_id: delta.id,
      administered_at: '2026-11-09T20:00:00Z',
      timezone: 'America/Denver',
      dose: 2,
      dose_unit: 'mL',
      status: 'taken',
      source: 'prn',
      side_effects: [],
      idempotency_key: 'prn-delta',
    })
    expect(changed?.default_dose).toBe(25)
    expect(repeated.dose).toBe(5)

    const questionnaire = await createQuestionnaire(user, {
      stable_key: 'synthetic_midday',
      display_name: 'Synthetic midday',
      moment: 'midday',
      enabled: true,
      questions: [
        {
          stable_key: 'focus',
          prompt: 'Synthetic focus?',
          response_type: 'likert',
          required: true,
          enabled: true,
          sort_order: 0,
          metric_name: 'synthetic_midday_focus',
          unit: 'score',
          anchors: {},
          config: { min: 1, max: 5 },
        },
      ],
    })
    const assessment = await createAssessment(user, {
      template_id: questionnaire.id,
      assessed_at: '2026-11-09T19:00:00Z',
      timezone: 'America/Denver',
      responses: [
        {
          question_id: questionnaire.questions[0].id,
          question_version: questionnaire.questions[0].version,
          value: 4,
        },
      ],
    })
    expect(assessment.responses[0].value).toBe(4)
    const questionVersions = await query(
      user,
      `SELECT snapshot FROM assessment_question_versions WHERE question_id=$1`,
      [questionnaire.questions[0].id],
    )
    expect(questionVersions.rows[0].snapshot.prompt).toBe('Synthetic focus?')
    const assessmentMetric = await query(
      user,
      `SELECT value FROM time_series WHERE source=$1 AND deleted_at IS NULL`,
      [`assessment:${assessment.id}`],
    )
    expect(Number(assessmentMetric.rows[0].value)).toBe(4)

    const treatmentType = await createTreatmentType(user, {
      key: 'synthetic_treatment',
      display_name: 'Synthetic treatment',
      category: 'test',
      active: true,
      default_follow_up_hours: [2, 24],
    })
    const treatment = await createTreatmentSession(user, {
      treatment_type_id: treatmentType.id,
      actual_start: '2026-11-09T21:00:00Z',
      timezone: 'America/Denver',
      status: 'completed',
      adverse_events: [],
      metadata: {},
      follow_up_hours: [24],
    })
    await createAdministration(user, {
      substance_id: delta.id,
      treatment_session_id: treatment.id,
      administered_at: '2026-11-09T21:05:00Z',
      timezone: 'America/Denver',
      dose: 1,
      dose_unit: 'mL',
      status: 'taken',
      source: 'treatment',
      side_effects: [],
      idempotency_key: 'treatment-dose',
    })

    for (const [stable_key, moment, stage, assessed_at] of [
      ['synthetic_post', 'post_treatment', 'post_session', '2026-11-09T22:00:00Z'],
      ['synthetic_next_day', 'follow_up', 'next_day', '2026-11-10T18:00:00Z'],
    ] as const) {
      const template = await createQuestionnaire(user, {
        stable_key,
        display_name: stable_key,
        moment,
        enabled: true,
        questions: [
          {
            stable_key: 'wellbeing',
            prompt: 'Synthetic wellbeing?',
            response_type: 'numeric',
            required: true,
            enabled: true,
            sort_order: 0,
            metric_name: `${stable_key}_score`,
            unit: 'score',
            anchors: {},
            config: { min: 0, max: 10 },
          },
        ],
      })
      await createAssessment(user, {
        template_id: template.id,
        treatment_session_id: treatment.id,
        stage,
        assessed_at,
        timezone: 'America/Denver',
        responses: [
          {
            question_id: template.questions[0].id,
            question_version: template.questions[0].version,
            value: 7,
          },
        ],
      })
    }
    const contextType = await createContextEventType(user, {
      key: 'synthetic_context',
      display_name: 'Synthetic context',
      active: true,
    })
    await createContextEvent(user, {
      event_type_id: contextType.id,
      started_at: '2026-11-09T17:00:00Z',
      timezone: 'America/Denver',
      metadata: {},
    })

    const today = await getToday(user, 'America/Denver', '2026-11-09')
    expect(today.due_regimens[0].incomplete_item_ids).toContain(regimen.items[2].id)
    expect(today.due_regimens[0].state).toBe('partial')

    const timeline = await getTimeline(user, '2026-11-09T00:00:00Z', '2026-11-11T00:00:00Z')
    expect(timeline.some((entry) => entry.type === 'treatment')).toBe(true)
    expect(timeline.some((entry) => entry.type === 'assessment')).toBe(true)
    expect(timeline.some((entry) => entry.type === 'context')).toBe(true)
    const exported = await exportPharmacology(user)
    expect(exported.substances).toHaveLength(4)
    expect(exported.administration_event_revisions).toHaveLength(1)
    expect(exported.assessment_responses).toHaveLength(3)
    expect(exported.context_events).toHaveLength(1)
  })

  test('projects mapped single-choice assessments and simple-food context events into metrics without turning unknown into zero', async () => {
    const user = getTestUser()
    const questionnaire = await createQuestionnaire(user, {
      stable_key: 'simple_food_daily_test',
      display_name: 'Simple food daily test',
      moment: 'custom',
      enabled: true,
      questions: [
        {
          stable_key: 'produce_frequency',
          prompt: 'How often did you eat vegetables or fruit today?',
          response_type: 'single_choice',
          required: false,
          enabled: true,
          sort_order: 0,
          metric_name: 'simple_food_produce_frequency',
          unit: 'ordinal',
          anchors: {},
          config: {
            numeric_map: { none: 0, once: 1, twice_or_more: 2 },
            options: [
              { value: 'none', label: 'None' },
              { value: 'once', label: 'Once' },
              { value: 'twice_or_more', label: 'Twice or more' },
              { value: 'unknown', label: 'Not sure' },
            ],
          },
        },
      ],
    })

    const assessment = await createAssessment(user, {
      template_id: questionnaire.id,
      assessed_at: '2026-11-11T19:00:00Z',
      timezone: 'America/Denver',
      responses: [
        {
          question_id: questionnaire.questions[0].id,
          question_version: questionnaire.questions[0].version,
          value: 'twice_or_more',
        },
      ],
    })
    let projected = await query(
      user,
      `SELECT value FROM time_series WHERE source=$1 AND metric='simple_food_produce_frequency' AND deleted_at IS NULL`,
      [`assessment:${assessment.id}`],
    )
    expect(Number(projected.rows[0].value)).toBe(2)

    const unknown = await createAssessment(user, {
      template_id: questionnaire.id,
      assessed_at: '2026-11-12T19:00:00Z',
      timezone: 'America/Denver',
      responses: [
        {
          question_id: questionnaire.questions[0].id,
          question_version: questionnaire.questions[0].version,
          value: 'unknown',
        },
      ],
    })
    projected = await query(
      user,
      `SELECT value FROM time_series WHERE source=$1 AND metric='simple_food_produce_frequency' AND deleted_at IS NULL`,
      [`assessment:${unknown.id}`],
    )
    expect(projected.rows).toHaveLength(0)

    const fullnessType = await createContextEventType(user, {
      key: 'simple_food_fullness',
      display_name: 'Simple Food · Fullness',
      description: 'Simple food fullness test',
      active: true,
    })
    const entry = await createContextEvent(user, {
      event_type_id: fullnessType.id,
      started_at: '2026-11-11T20:15:00Z',
      timezone: 'America/Denver',
      intensity: 4,
      notes: 'Testing projection',
      metadata: { source: 'simple_food' },
    })
    let eventProjection = await query(
      user,
      `SELECT value, deleted_at FROM time_series WHERE source=$1 AND metric='simple_food_fullness'`,
      [`sfctx:${entry.id}`],
    )
    expect(Number(eventProjection.rows[0].value)).toBe(4)
    expect(eventProjection.rows[0].deleted_at).toBeNull()

    await updateContextEvent(user, entry.id, {
      intensity: 1,
      notes: 'Corrected',
    })
    eventProjection = await query(
      user,
      `SELECT value, deleted_at FROM time_series WHERE source=$1 AND metric='simple_food_fullness' AND deleted_at IS NULL`,
      [`sfctx:${entry.id}`],
    )
    expect(Number(eventProjection.rows[0].value)).toBe(1)

    await query(user, `UPDATE context_events SET intensity = NULL, updated_at = NOW() WHERE id = $1`, [
      entry.id,
    ])
    const refreshed = await updateContextEvent(user, entry.id, { notes: 'No intensity now' })
    expect(refreshed).not.toBeNull()
    expect(refreshed?.intensity).toBeUndefined()
    const stored = await query(user, 'SELECT intensity FROM context_events WHERE id = $1', [entry.id])
    expect(stored.rows[0].intensity).toBeNull()
    eventProjection = await query(
      user,
      `SELECT deleted_at FROM time_series WHERE source=$1 AND metric='simple_food_fullness'`,
      [`sfctx:${entry.id}`],
    )
    expect(eventProjection.rows[0].deleted_at).not.toBeNull()
  })
})
