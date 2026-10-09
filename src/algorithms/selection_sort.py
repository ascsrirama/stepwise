NAME = "Selection Sort"
DESCRIPTION = (
    "Finds the smallest remaining value and swaps it into the next open position, "
    "one slot at a time. It always makes the same number of comparisons, however the array starts."
)
COMPLEXITY = {"best": "O(n²)", "average": "O(n²)", "worst": "O(n²)", "space": "O(1)"}
STABLE = False


def sort(a):
    n = len(a)
    for i in range(n - 1):
        smallest = i
        for j in range(i + 1, n):
            if a.less(j, smallest):
                smallest = j
        a.swap(i, smallest)
        a.mark_sorted(i)
