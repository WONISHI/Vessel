import { expect, it } from 'vitest'
import { calculate } from '../../packages/@vessel/esearch-capture/arithmetic'
it('supports the capture size bar arithmetic without evaluating JavaScript', () => {
 expect(calculate('(1920 - 100) / 2')).toBe(910)
 expect(calculate('12.5 * 2 + -5')).toBe(20)
 for (const value of ['1/0', 'alert(1)', 'process.exit()', '1 +', '(1+2', '2**10', '']) expect(calculate(value)).toBeNull()
})
