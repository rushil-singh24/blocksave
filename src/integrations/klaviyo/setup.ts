import { ALERT_FATIGUE, ENGAGED_DAYS } from '@/domain/config'
import { METRICS } from '../messaging/types'
import { call, pages, type KlaviyoClient } from './client'
import { EMAIL_NAMES, klaviyoEmail } from './emails'
import { eventBody } from './gateway'
import { ALERT_EMAILS, ALERT_FLOW, flowName, CONFIRM_LIST_NAME, LIST_NAME, NATIVE, SEGMENTS } from './names'

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Report = (line: string) => void

const atLeast = (value: number) => ({
  type: 'numeric' as const,
  operator: 'greater-than-or-equal' as const,
  value,
})
const none = { type: 'numeric' as const, operator: 'equals' as const, value: 0 }
const inTheLast = (quantity: number) => ({
  type: 'date' as const,
  operator: 'in-the-last' as const,
  unit: 'day' as const,
  quantity,
})
const is = (property: string, value: string) => ({
  property,
  filter: { type: 'string' as const, operator: 'equals' as const, value },
})
const isTrue = (property: string) => ({
  property,
  filter: { type: 'boolean' as const, operator: 'equals' as const, value: true },
})

/** Creates whatever is missing in the account. Safe to run again. It never sends an email and never turns a flow on. */
export async function setUpKlaviyo(client: KlaviyoClient, report: Report) {
  const metrics = async () => {
    const found = new Map<string, string>()
    for await (const page of pages((pageCursor) => client.metrics.getMetrics({ pageCursor })))
      for (const m of page.data) if (m.attributes.name) found.set(m.attributes.name, m.id)
    return found
  }

  // 1. A metric exists only once an event uses it, and segments and flows need its id.
  let known = await metrics()
  const missing = Object.values(METRICS).filter((m) => !known.has(m))
  for (const metric of missing) {
    await call(() =>
      client.events.createEvent(
        eventBody({
          id: `seed:setup:${metric}`,
          metric,
          dealId: null,
          occurredAt: new Date(),
          properties: { note: 'Created by BlockSave setup', email_ok: false },
          person: {
            id: 'blocksave-setup',
            name: 'Setup',
            email: null,
            areaId: 'none',
            areaLabel: 'None',
            services: [],
            signupSource: 'setup',
            isSimulated: true,
          },
        }),
      ),
    )
  }
  for (let i = 0; i < 40 && Object.values(METRICS).some((m) => !known.has(m)); i++) {
    await pause(3_000)
    known = await metrics()
  }
  const metric = (name: string) => {
    const id = known.get(name)
    if (!id)
      throw new Error(
        `Klaviyo has not finished creating the metric "${name}". Wait a minute and run this again.`,
      )
    return id
  }
  report(`Metrics: ${Object.values(METRICS).length} ready, ${missing.length} new`)

  // 2. The list people are subscribed to when they tick a consent box, and one that asks people who had unsubscribed to confirm first.
  for (const [name, optInProcess] of [
    [LIST_NAME, 'single_opt_in'],
    [CONFIRM_LIST_NAME, 'double_opt_in'],
  ] as const) {
    const there = (await call(() => client.lists.getLists({ filter: `equals(name,"${name}")` }))).body.data[0]
    if (!there)
      await call(() =>
        client.lists.createList({ data: { type: 'list', attributes: { name, optInProcess } } }),
      )
    report(`List "${name}": ${there ? 'already there' : 'created'}`)
  }

  // 3. Templates. Flows keep their own copy, so changes are written to both.
  const templates = new Map<string, { id: string; html: string }>()
  for await (const page of pages((pageCursor) => client.templates.getTemplates({ pageCursor })))
    for (const t of page.data) templates.set(t.attributes.name, { id: t.id, html: t.attributes.html ?? '' })
  const templateIds = new Map<string, string>()
  for (const name of EMAIL_NAMES) {
    const { html, text, version } = klaviyoEmail(name)
    const existing = templates.get(flowName(name))
    if (!existing) {
      const made = await call(() =>
        client.templates.createTemplate({
          data: { type: 'template', attributes: { name: flowName(name), editorType: 'CODE', html, text } },
        }),
      )
      templateIds.set(name, made.body.data.id)
    } else {
      templateIds.set(name, existing.id)
      if (!existing.html.includes(version))
        await call(() =>
          client.templates.updateTemplate(existing.id, {
            data: { type: 'template', id: existing.id, attributes: { html, text } },
          }),
        )
    }
    report(
      `Template "${flowName(name)}": ${!existing ? 'created' : existing.html.includes(version) ? 'up to date' : 'updated'}`,
    )
  }

  // 4. Flows, always as drafts.
  const sender = (await call(() => client.accounts.getAccounts())).body.data[0]?.attributes.contactInformation
    .defaultSenderEmail
  const flows = new Map<string, { id: string; status: string }>()
  for await (const page of pages((pageCursor) => client.flows.getFlows({ pageCursor })))
    for (const f of page.data)
      if (!f.attributes.archived)
        flows.set(f.attributes.name ?? '', { id: f.id, status: f.attributes.status ?? '' })
  for (const name of EMAIL_NAMES) {
    const existing = flows.get(flowName(name))
    const { subject, preview, html, text, version } = klaviyoEmail(name)
    if (existing) {
      const copied = await flowTemplateId(client, existing.id)
      const isCurrent = async () =>
        (await call(() => client.templates.getTemplate(copied))).body.data.attributes.html?.includes(
          version,
        ) ?? false
      if (!(await isCurrent())) {
        await call(() =>
          client.templates.updateTemplate(copied, {
            data: { type: 'template', id: copied, attributes: { html, text } },
          }),
        )
        if (!(await isCurrent()))
          throw new Error(
            `The email inside the flow "${flowName(name)}" is out of date and could not be updated. Delete that draft flow in Klaviyo and run this again.`,
          )
      }
      report(`Flow "${flowName(name)}": already there (${existing.status})`)
      continue
    }
    const made = await call(() =>
      client.flows.createFlow({
        data: {
          type: 'flow',
          attributes: {
            name: flowName(name),
            definition: {
              triggers: [
                {
                  type: 'metric',
                  id: metric(name),
                  // Booking emails go only to people who ticked the booking box. Alerts and reminders are already limited by our matching.
                  triggerFilter: ALERT_EMAILS.includes(name)
                    ? null
                    : {
                        conditionGroups: [
                          {
                            conditions: [
                              {
                                type: 'metric-property',
                                metricId: metric(name),
                                field: 'email_ok',
                                filter: { type: 'boolean', operator: 'equals', value: true },
                              },
                            ],
                          },
                        ],
                      },
                },
              ],
              profileFilter: {
                conditionGroups: [
                  {
                    conditions: [
                      {
                        type: 'profile-marketing-consent',
                        consent: {
                          channel: 'email',
                          canReceiveMarketing: true,
                          consentStatus: { subscription: 'subscribed', filters: null },
                        },
                      },
                    ],
                  },
                ],
              },
              actions: [
                {
                  temporaryId: 'email',
                  type: 'send-email',
                  links: { next: null },
                  data: {
                    status: 'draft',
                    message: {
                      name,
                      templateId: templateIds.get(name)!,
                      subjectLine: subject,
                      previewText: preview,
                      fromLabel: 'BlockSave',
                      fromEmail: sender,
                      smartSendingEnabled: false,
                      transactional: false,
                      addTrackingParams: false,
                    },
                  },
                },
              ],
              entryActionId: 'email',
            },
          },
        },
      } as unknown as Parameters<typeof client.flows.createFlow>[0]),
    )
    flows.set(flowName(name), { id: made.body.data.id, status: made.body.data.attributes.status ?? 'draft' })
    report(`Flow "${flowName(name)}": created as ${made.body.data.attributes.status}`)
  }

  // 5. Segments that the app reads back.
  const simulated = { filters: [isTrue('is_simulated')] }
  const count = (metricId: string, filter: object, days: number, metricFilters?: object[]) => ({
    type: 'profile-metric',
    metricId,
    measurement: 'count',
    measurementFilter: filter,
    timeframeFilter: inTheLast(days),
    metricFilters: metricFilters ?? null,
  })
  const any = (...conditions: object[]) => ({ conditions })
  const definitions: Record<string, object[]> = {
    [SEGMENTS.fatigued]: [
      any(
        count(metric(NATIVE.received), atLeast(ALERT_FATIGUE.received), ALERT_FATIGUE.days, [
          is('$flow', flows.get(ALERT_FLOW)!.id),
        ]),
        count(
          metric(METRICS.crewNearby),
          atLeast(ALERT_FATIGUE.received),
          ALERT_FATIGUE.days,
          simulated.filters,
        ),
      ),
      any(count(metric(NATIVE.clicked), none, ALERT_FATIGUE.days)),
      any(count(metric(METRICS.dealViewed), none, ALERT_FATIGUE.days)),
    ],
    [SEGMENTS.engaged]: [
      any(
        count(metric(NATIVE.clicked), atLeast(1), ENGAGED_DAYS),
        count(metric(METRICS.dealViewed), atLeast(1), ENGAGED_DAYS, [is('source', 'email')]),
        count(metric(METRICS.dealJoined), atLeast(1), ENGAGED_DAYS),
      ),
    ],
  }
  for (const [name, conditionGroups] of Object.entries(definitions)) {
    const there = (await call(() => client.segments.getSegments({ filter: `equals(name,"${name}")` }))).body
      .data[0]
    if (!there)
      await call(() =>
        client.segments.createSegment({
          data: { type: 'segment', attributes: { name, definition: { conditionGroups } } },
        } as unknown as Parameters<typeof client.segments.createSegment>[0]),
      )
    report(`Segment "${name}": ${there ? 'already there' : 'created'}`)
  }
}

/** A flow sends its own copy of the template. The SDK leaves flow actions in Klaviyo's snake_case when it reads them. */
export async function flowTemplateId(client: KlaviyoClient, flowId: string): Promise<string> {
  const { body } = await call(() => client.flows.getFlow(flowId, { additionalFieldsFlow: ['definition'] }))
  const actions = (body.data.attributes.definition?.actions ?? []) as unknown as {
    type?: string
    data?: { message?: { template_id?: string | null; templateId?: string | null } }
  }[]
  const message = actions.find((a) => a.type === 'send-email')?.data?.message
  const id = message?.template_id ?? message?.templateId
  if (!id) throw new Error(`Could not find the email inside flow ${flowId}`)
  return id
}
