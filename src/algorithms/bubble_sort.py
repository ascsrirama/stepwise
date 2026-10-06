NAME = "Bubble Sort"
DESCRIPTION = (
    "Sweeps the array again and again, swapping neighbours that are out of order. "
    "Each pass carries the largest remaining value to the end. "
    "It stops early when a pass makes no swaps."
)
COMPLEXITY = {"best": "O(n)", "average": "O(n²)", "worst": "O(n²)", "space": "O(1)"}
STABLE = True


def sort(a):
    for end in range(len(a) - 1, 0, -1):
        swapped = False
        for i in range(end):
            if a.compare(i, i + 1) > 0:
                a.swap(i, i + 1)
                swapped = True
        a.mark_sorted(end)
        if not swapped:
            break
