NAME = "Insertion Sort"
DESCRIPTION = (
    "Grows a sorted prefix one value at a time, sliding each new value left until it fits. "
    "Very fast on arrays that are already nearly sorted."
)
COMPLEXITY = {"best": "O(n)", "average": "O(n²)", "worst": "O(n²)", "space": "O(1)"}
STABLE = True


def sort(a):
    for i in range(1, len(a)):
        j = i
        while j > 0 and a.compare(j - 1, j) > 0:
            a.swap(j - 1, j)
            j -= 1
