/**
 * Wait for a promise, but not longer than the time limit.
 *
 * @throws when the promise rejects or the time is over. The work behind the promise is not stopped.
 */
export async function withTimeLimit<T>(promise: Promise<T>, timeLimitMs: number, description: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined = undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${description} did not finish in ${timeLimitMs / 1000} s.`)), timeLimitMs);
    });
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
}
