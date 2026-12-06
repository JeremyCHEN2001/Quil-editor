"""Run with Python and z3-solver. Each obligation checks the negated postcondition."""
from z3 import And, Bool, If, Implies, Ints, Not, Or, Reals, Solver, sat, unsat


def prove(name, assumptions, conclusion):
    solver = Solver()
    solver.add(assumptions, Not(conclusion))
    result = solver.check()
    if result != unsat:
        raise AssertionError((name, result, solver.model() if result == sat else "unknown"))
    print("proved", name)


# cut is the first index with coordinate >= query, or n. Sorted coordinates
# give exactly the predicate (i < cut) at every index, including plateaus.
n, lo, hi, cut = Ints("n lo hi cut")
mid = lo + (hi - lo) / 2
bounds = And(0 <= lo, lo <= cut, cut <= hi, hi <= n)
prove("initial interval contains cut", And(0 <= cut, cut <= n),
      And(0 <= cut, cut <= n, n >= 0))
step = And(bounds, lo < hi)
left = If(mid < cut, mid + 1, lo)
right = If(mid < cut, hi, mid)
prove("iteration reads a valid index", step, And(lo <= mid, mid < hi))
prove("iteration preserves cut", step,
      And(0 <= left, left <= cut, cut <= right, right <= n))
prove("width halves and strictly decreases", step,
      And(right - left <= (hi - lo) / 2, right - left < hi - lo))
prove("termination returns first matching index", And(bounds, lo == hi), lo == cut)

# Induction over the retained prefix, with increasing candidate line numbers.
prior, last, candidate, end = Reals("prior last candidate end")
accept = And(last <= candidate, candidate <= end)
prove("anchor append extends an ordered bounded prefix",
      And(0 <= prior, prior <= last, last <= end),
      And(prior <= last, last <= If(accept, candidate, last), If(accept, candidate, last) <= end))

# A lower-bound result inside the array brackets the query strictly on its left.
a, b, q = Reals("a b q")
prove("interpolation denominator is positive", And(a < q, q <= b), b - a > 0)
prove("interpolation fraction is bounded", And(a < q, q <= b),
      And(q - a >= 0, q - a <= b - a))
y0, y1, alpha = Reals("y0 y1 alpha")
value = y0 + alpha * (y1 - y0)
prove("interpolation stays between ordered outputs", And(0 <= alpha, alpha <= 1, y0 <= y1),
      And(y0 <= value, value <= y1))

# Model the native-prompt branch of confirmReplacement (choice is any integer).
dirty, saved = Bool("dirty"), Bool("saved")
choice, = Ints("choice")
allowed = If(dirty, Or(choice == 1, And(choice == 0, saved)), True)
prove("dirty replacement needs discard or successful save", dirty,
      allowed == Or(choice == 1, And(choice == 0, saved)))
prove("cancel and failed save retain the dirty document", dirty,
      Implies(Or(And(choice != 0, choice != 1), And(choice == 0, Not(saved))), Not(allowed)))

# Witness for the old adjacent-input filter: y1 and y3 survive despite y3 < y1.
s = Solver()
s.add(prior == 0, last == 30, candidate == 10, end == 20,
      last >= prior, candidate < last, end >= candidate, end < last)
assert s.check() == sat
print("counterexample: input heights [0, 30, 10, 20] retained [0, 30, 20] by the old filter")
