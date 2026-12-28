import { PRIVACY_FLOOR } from './config'

/** Sign-up ranges for the map. Fixed, so a shade means the same thing in every week and for every shop. */
export const SIGNUP_BANDS = [
  { from: PRIVACY_FLOOR, label: '5 to 7' },
  { from: 8, label: '8 to 11' },
  { from: 12, label: '12 to 19' },
  { from: 20, label: '20 to 49' },
  { from: 50, label: '50 or more' },
] as const

export type SignupBand = 0 | 1 | 2 | 3 | 4 | 5

/** The band number, or 0 for every count a business may not see. Those must all look the same. */
export function signupBand(signedUp: number): SignupBand {
  return SIGNUP_BANDS.filter((b) => signedUp >= b.from).length as SignupBand
}
