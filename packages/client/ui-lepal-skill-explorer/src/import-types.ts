/** Review result types shared by the Host review service and its browser API. */

/** Reviewer verdict from one candidate bundle. */
export type ImportReviewVerdict = 'allow' | 'allow-with-warnings' | 'block' | 'needs-human-review'

/** One actionable issue returned by skill-reviewer. */
export interface ImportReviewFinding {
  readonly severity: 'high' | 'medium' | 'low' | 'info'
  readonly evidence: string
  readonly finding: string
  readonly impact: string
  readonly fix: string
  readonly source?: 'local' | 'ai'
  readonly rule?: string
}

/** One reviewed candidate shown before import. */
export interface ReviewedImportCandidate {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly files: readonly string[]
  readonly verdict: ImportReviewVerdict
  readonly summary: string
  readonly findings: readonly ImportReviewFinding[]
  readonly residualRisk: string
  readonly category: string
  readonly categorySource: 'llm' | 'other'
  readonly reviewSource?: 'ai' | 'local'
}
