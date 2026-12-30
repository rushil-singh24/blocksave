import { createHash } from 'node:crypto'
import { METRICS } from '../messaging/types'

/**
 * Each email is written once. In Klaviyo the slots become template tags; in the app they become real values.
 * That keeps the preview and the real email the same.
 */
interface Slots {
  text(key: string): string
  when(key: string, yes: string, no?: string): string
  each(key: string, item: (slots: Slots) => string): string
  unsubscribe: string
  sender: string
}

const tags = (scope: string): Slots => ({
  text: (key) => `{{ ${scope}.${key}|escape }}`,
  when: (key, yes, no = '') => `{% if ${scope}.${key} %}${yes}{% else %}${no}{% endif %}`,
  each: (key, item) => `{% for item in ${scope}.${key} %}${item(tags('item'))}{% endfor %}`,
  unsubscribe: '{% unsubscribe_link %}',
  sender: '{{ organization.name }}, {{ organization.full_address }}',
})

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const values = (data: Record<string, unknown>, clean: (v: unknown) => string = escape): Slots => ({
  text: (key) => clean(data[key]),
  when: (key, yes, no = '') => (data[key] ? yes : no),
  each: (key, item) =>
    ((data[key] as Record<string, unknown>[] | undefined) ?? [])
      .map((row) => item(values(row, clean)))
      .join(''),
  unsubscribe: '#',
  sender: 'BlockSave, sender address added by Klaviyo',
})

interface Email {
  subject(s: Slots): string
  preview(s: Slots): string
  title(s: Slots): string
  body(s: Slots): string[]
  street: boolean
  button?: { label(s: Slots): string }
  /** The slot holding a link to pass on. It is spelled out, so it can be copied. */
  share?: string
  /** Why this person gets this email. */
  reason: string
}

const BOOKING = 'You get this because you asked for emails about this booking.'
const when = (s: Slots) => `${s.text('service_date')}, ${s.text('arrival_window')}`

const EMAILS: Record<string, Email> = {
  [METRICS.crewNearby]: {
    subject: (s) => `A ${s.text('service_label')} crew is coming to ${s.text('area_label')}`,
    preview: (s) => `From $${s.text('start_price')}, down to $${s.text('best_price')} as neighbors join.`,
    title: (s) => `A crew will be near you on ${s.text('service_date')}`,
    body: (s) => [
      `${s.text('business')} is doing ${s.text('service_label')} around ${s.text('area_label')}, ${s.text('arrival_window')}.`,
      `The price starts at $${s.text('start_price')}. It drops for everyone as neighbors join, down to $${s.text('best_price')} with ${s.text('best_price_homes')} homes.`,
      `The visit goes ahead once ${s.text('min_homes')} homes join. Join by ${s.text('join_by')}. If too few do, you pay nothing.`,
    ],
    street: true,
    button: { label: () => 'See the price and join' },
    reason: 'You get this because you asked BlockSave to tell you when a crew is nearby.',
  },
  [METRICS.dealJoined]: {
    subject: (s) => `You joined the block: $${s.text('price_now')} right now`,
    preview: (s) =>
      s.when(
        'next_price',
        `The price drops to $${s.text('next_price')} when more neighbors join.`,
        'This is the lowest price.',
      ),
    title: () => 'You joined the block',
    body: (s) => [
      `${s.text('business')} has you down for ${s.text('service_label')} on ${when(s)}.`,
      `The price is $${s.text('price_now')} now. ` +
        s.when(
          'next_price',
          `It drops to $${s.text('next_price')} for everyone when ${s.text('homes_to_next_drop')} more join. Send a neighbor this link: ${s.text('share_link')}`,
          'That is the lowest it goes.',
        ),
      'We will email you when the block is confirmed.',
    ],
    street: true,
    button: { label: () => 'See your booking' },
    reason: BOOKING,
  },
  [METRICS.priceDropped]: {
    subject: (s) => `Your price dropped to $${s.text('new_price')}`,
    preview: (s) => `${s.text('homes_joined')} homes are booked. It was $${s.text('old_price')}.`,
    title: (s) => `Your price is now $${s.text('new_price')}`,
    body: (s) => [
      `Another neighbor joined, so your price went from $${s.text('old_price')} to $${s.text('new_price')}. You do not need to do anything.`,
      `${s.text('business')} is still set for ${when(s)}.`,
    ],
    street: true,
    button: { label: () => 'See your booking' },
    reason: BOOKING,
  },
  [METRICS.dealConfirmed]: {
    subject: (s) => `Confirmed for ${s.text('service_date')}: $${s.text('final_price')}`,
    preview: (s) =>
      `${s.text('homes_joined')} homes are booked. ${s.text('business')} arrives ${s.text('arrival_window')}.`,
    title: () => 'Your block is confirmed',
    body: (s) => [
      `${s.text('homes_joined')} homes are booked, so ${s.text('business')} is coming on ${when(s)}.`,
      `Your final price is $${s.text('final_price')}. You pay ${s.text('business')} after the work is done.`,
    ],
    street: true,
    button: { label: () => 'See your booking' },
    reason: BOOKING,
  },
  [METRICS.dealNotFilled]: {
    subject: (s) => `Not enough homes joined for ${s.text('service_date')}`,
    preview: () => 'The visit is off, and you owe nothing.',
    title: () => 'This visit is not going ahead',
    body: (s) => [
      `${s.text('business')} needed ${s.text('min_homes')} homes near ${s.text('area_label')} and did not reach that by the deadline. You owe nothing.`,
    ],
    street: false,
    reason: BOOKING,
  },
  [METRICS.closingSoon]: {
    subject: (s) => `Join by ${s.text('join_by')}: ${s.text('service_label')} for $${s.text('your_price')}`,
    preview: (s) => `${s.text('homes_text')} booked so far. The block closes ${s.text('deadline')}.`,
    title: () => 'This block closes soon',
    body: (s) => [
      `${s.text('business')} is doing ${s.text('service_label')} around ${s.text('area_label')} on ${when(s)}. You can join until ${s.text('deadline')}.`,
      `${s.text('homes_text')} booked so far, and the price is $${s.text('price_now')}. ` +
        s.when(
          'drops_with_you',
          `If you join, it drops to $${s.text('your_price')} for everyone.`,
          s.when(
            'next_price',
            `It drops to $${s.text('next_price')} for everyone when ${s.text('homes_to_next_drop')} more join.`,
            'This is the lowest it goes.',
          ),
        ),
      s.when(
        'homes_needed',
        `The visit goes ahead if ${s.text('homes_needed')} or more join. If too few do, you pay nothing.`,
        'Enough homes are booked for the visit to go ahead.',
      ),
    ],
    street: true,
    button: { label: (s) => `See the block and join for $${s.text('your_price')}` },
    reason:
      'You get this because you asked BlockSave for alerts, and you looked at this block. We send one reminder for each block.',
  },
  [METRICS.jobCompleted]: {
    subject: (s) => `Thanks for joining the block with ${s.text('business')}`,
    preview: (s) =>
      `Your price was $${s.text('final_price')}.` +
      s.when('saved', ` That is $${s.text('saved')} less than the price for one home.`),
    title: () => 'Thanks for joining the block',
    body: (s) => [
      `${s.text('business')} marked your ${s.text('service_label')} on ${s.text('service_date')} as done.`,
      `Your price was $${s.text('final_price')}.` +
        s.when(
          'saved',
          ` With only one home it would have been $${s.text('one_home_price')}, so you saved $${s.text('saved')}.`,
        ),
      'Know a neighbor who would like to hear when a crew is coming? Send them this link to sign up:',
    ],
    street: false,
    share: 'share_link',
    reason: BOOKING,
  },
}

export const EMAIL_NAMES = Object.keys(EMAILS)
const FONT = "font-family:'Overpass',Arial,Helvetica,sans-serif"
const BODY = "font-family:'Public Sans',Arial,Helvetica,sans-serif"

const house = (h: Slots, style: string, color: string) =>
  `<td align="center" height="40" bgcolor="${color}" style="background:${color};${style};${FONT};font-size:16px;font-weight:800">${h.text('home')}</td>`

/**
 * One cell per spot: filled green once a home has joined, with the price under it. Text and cell colors only, so it reads with images off.
 * Klaviyo tidies HTML when it saves, which breaks a condition placed inside a tag. Conditions here always wrap whole elements.
 */
const street = (s: Slots) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:8px 0 24px"><tr>${s.each(
    'street',
    (h) =>
      `<td align="center" valign="bottom" style="padding:0 2px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${h.when(
        'joined',
        house(h, 'border:2px solid #00603f;color:#ffffff', '#00603f'),
        house(h, 'border:2px solid #7c898f;color:#546168', '#ffffff'),
      )}</tr></table></td>`,
  )}</tr><tr>${s.each('street', () => '<td bgcolor="#1e2528" height="8" style="background:#1e2528;font-size:0;line-height:0">&nbsp;</td>')}</tr><tr>${s.each(
    'street',
    (h) =>
      `<td align="center" style="${FONT};font-size:14px;line-height:20px;padding-top:8px;color:#1e2528;white-space:nowrap">${h.when('current', `<strong style="background:#ffb81c;padding:2px 4px">${h.text('label')}</strong>`, h.text('label'))}&nbsp;</td>`,
  )}</tr></table>`

const page = (email: Email, s: Slots) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BlockSave</title></head>
<body style="margin:0;padding:0;background:#eef2f3">
<div style="display:none;max-height:0;overflow:hidden">${email.preview(s)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef2f3" style="background:#eef2f3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td bgcolor="#00603f" style="background:#00603f;padding:14px 24px;${FONT};font-size:22px;font-weight:800;color:#ffffff">BlockSave</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:28px 24px;${BODY};font-size:16px;line-height:25px;color:#1e2528">
<h1 style="margin:0 0 16px;${FONT};font-size:28px;line-height:32px;font-weight:800;color:#1e2528">${email.title(s)}</h1>
${email
  .body(s)
  .map((p) => `<p style="margin:0 0 16px">${p}</p>`)
  .join('\n')}
${email.share ? `<p style="margin:0 0 16px"><a href="${s.text(email.share)}" style="color:#00603f;font-weight:700;word-break:break-all">${s.text(email.share)}</a></p>` : ''}${email.street ? street(s) : ''}
${email.button ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#ffb81c" style="background:#ffb81c;border-radius:4px"><a href="${s.text('link')}" style="display:inline-block;padding:14px 22px;${FONT};font-size:18px;font-weight:800;color:#1e2528;text-decoration:none">${email.button.label(s)}</a></td></tr></table>` : ''}
</td></tr>
<tr><td style="padding:20px 24px;${BODY};font-size:14px;line-height:21px;color:#546168">${email.reason} <a href="${s.unsubscribe}" style="color:#00603f">Unsubscribe</a><br>${s.sender}</td></tr>
</table></td></tr></table></body></html>`

/** What Klaviyo stores. */
export function klaviyoEmail(metric: string) {
  const email = EMAILS[metric]!
  const s = tags('event')
  // Subject lines are plain text, so escaping there would show codes to the reader.
  const plain = (line: string) => line.replaceAll('|escape', '')
  const html = page(email, s)
  // Klaviyo changes the HTML it stores, so setup compares this fingerprint to see whether a template is current.
  const version = createHash('sha256').update(html).digest('hex').slice(0, 12)
  return {
    subject: plain(email.subject(s)),
    preview: plain(email.preview(s)),
    version,
    html: html.replace('<title>', `<meta name="blocksave-version" content="${version}"><title>`),
    text: plain(
      [
        email.title(s),
        ...email.body(s),
        ...(email.share ? [s.text(email.share)] : []),
        ...(email.button ? [`${email.button.label(s)}: ${s.text('link')}`] : []),
        `${email.reason} Unsubscribe: ${s.unsubscribe}`,
        s.sender,
      ].join('\n\n'),
    ),
  }
}

/** What the app shows for one event, or null when that event sends no email. */
export function previewEmail(metric: string, properties: Record<string, unknown>) {
  const email = EMAILS[metric]
  if (!email || properties.email_ok === false) return null
  return {
    subject: email.subject(values(properties, String)),
    html: page(email, values(properties)).replace('<title>', '<base target="_top"><title>'),
  }
}
