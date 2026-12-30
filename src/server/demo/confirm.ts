import { env } from '../env'
import type { Homeowner } from '../services/homeowners'

/** Made-up people have no inbox, so the demo lets them stand in for the confirmation email. Never for a real person. */
export const canConfirmWithoutInbox = (person: Homeowner) =>
  env.hasDemoTools && (person.isSimulated || env.mode === 'demo')
