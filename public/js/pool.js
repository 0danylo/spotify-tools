// Runs an async function on every item, a few at a time. Stops at the first error.
export const forEachLimit = async (items, limit, run) => {
    const queue = [...items];
    let failed = false;

    const work = async () => {
        while (queue.length > 0 && !failed) {
            try {
                await run(queue.shift());
            } catch (error) {
                failed = true;
                throw error;
            }
        }
    };
    await Promise.all(Array.from({ length: limit }, work));
};
