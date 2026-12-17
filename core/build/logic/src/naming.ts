/** The branch that holds one ticket's work. The ticket id `<subtree>/NN` has a slash that a branch name keeps as a folder. */
export const branchName = (ticketId: string): string => `werk-build/${ticketId.replace('/', '-')}`

/** The id of the first run of a subtree, and of each later one. A run id holds letters, digits, dot and dash only, so a pipeline step can carry it. */
export const runIdFor = (subtree: string, earlierRuns: number): string => `${subtree}.r${earlierRuns + 1}`

/** A ticket id as one word of letters, digits and dashes: a step id, a folder name and a session tag all hold it. */
export const ticketWord = (ticketId: string): string => ticketId.replace('/', '-')

/** The tag that every event of one builder session records (#agents-cli-args). */
export const sessionTag = (run: string, ticketId: string, build: number, pass: number): string => `${run}.${ticketWord(ticketId)}.b${build}.p${pass}`
