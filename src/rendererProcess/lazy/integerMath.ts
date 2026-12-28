import { all, create } from "mathjs";

/** The same as mathjs, but it calculates whole numbers as BigInt, with all their digits. */
export const integerMath = create(all, { number: "bigint" });
// the "&" of mathjs fails for BigInt, although its function bitAnd() knows them
integerMath.import({ bitAnd: (a: bigint, b: bigint) => a & b }, { override: true });
