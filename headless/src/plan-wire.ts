import type { BoardView, BuildOffer, PlanDetail } from '@werk/wire'
import { CallError, call } from './call.ts'

// The page acts as the person: the claim `you` names them (#how-arch-identity).
const PERSON = 'you'

/** What the Build control of a decided card offers now. */
export const readOffer = (subtree: string): Promise<BuildOffer> => call<BuildOffer>('plan.offer', { subtree })

/** The press of Build. The core refuses it with the reason when the control is grey. */
export const buildSubtree = (subtree: string): Promise<{ plan: string; run: string; lines: string[] }> =>
  call('plan.build', { subtree, actor: PERSON })

/** The press of Resume: the merge loop starts again over the subtree's unfinished tickets. */
export const resumeSubtree = (subtree: string): Promise<{ run: string; resumed: boolean; lines: string[] }> =>
  call('run.start', { subtree, actor: PERSON })

/** The confirmed stop of a plan card. */
export const stopPlan = (plan: string): Promise<{ plan: string; lines: string[] }> => call('plan.stop', { plan, actor: PERSON })

/** The drawer of one plan card: the live log of its final held-out run and the digest of its run. */
export const readPlanDetail = (id: string): Promise<PlanDetail> => call<PlanDetail>('plan.detail', { id })

/** The offers of the plan cards' subtrees. A subtree whose card is no decided card has none, and its card shows no control. */
export async function readOffers(view: BoardView): Promise<Record<string, BuildOffer>> {
  const offers: Record<string, BuildOffer> = {}
  await Promise.all(
    [...new Set(view.plans.map((plan) => plan.subtree))].map(async (subtree) => {
      try {
        offers[subtree] = await readOffer(subtree)
      } catch (error) {
        if (!(error instanceof CallError)) throw error
      }
    }),
  )
  return offers
}

/** Runs the press of a Build or Resume control. The answer is the reason that the core gave when it refused. */
export async function pressBuild(subtree: string, action: BuildOffer['action']): Promise<string | undefined> {
  try {
    await (action === 'resume' ? resumeSubtree(subtree) : buildSubtree(subtree))
    return undefined
  } catch (error) {
    if (error instanceof CallError) return error.message
    throw error
  }
}
