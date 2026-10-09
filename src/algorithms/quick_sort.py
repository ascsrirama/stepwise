NAME = "Quick Sort"
DESCRIPTION = (
    "Picks a pivot, moves smaller values to its left and larger ones to its right, "
    "then sorts each side the same way. The pivot here is the last value in each range."
)
COMPLEXITY = {"best": "O(n log n)", "average": "O(n log n)", "worst": "O(n²)", "space": "O(log n)"}
STABLE = False


def partition(a, lo, hi):
    # The last value is the pivot. Everything left of `boundary` is smaller than it.
    boundary = lo
    for j in range(lo, hi):
        if a.less(j, hi):
            a.swap(boundary, j)
            boundary += 1
    # Drop the pivot between the two sides: that's its final place.
    a.swap(boundary, hi)
    a.mark_sorted(boundary)
    return boundary


def quick_sort(a, lo, hi):
    if lo < hi:
        p = partition(a, lo, hi)
        quick_sort(a, lo, p - 1)
        quick_sort(a, p + 1, hi)


def sort(a):
    quick_sort(a, 0, len(a) - 1)
