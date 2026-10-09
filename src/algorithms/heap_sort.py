NAME = "Heap Sort"
DESCRIPTION = (
    "Arranges the array into a max-heap, where every value is bigger than the two below it. "
    "Then it repeatedly moves the largest value to the end and repairs the heap."
)
COMPLEXITY = {"best": "O(n log n)", "average": "O(n log n)", "worst": "O(n log n)", "space": "O(1)"}
STABLE = False
# Show the heap as the binary tree it really is.
VIEW = "tree"


def sift_down(a, root, end):
    """Push a[root] down until it's bigger than both of its children (within a[:end])."""
    while True:
        child = 2 * root + 1
        if child >= end:
            return
        # Pick the bigger of the two children.
        if child + 1 < end and a.less(child, child + 1):
            child += 1
        if not a.less(root, child):
            return
        a.swap(root, child)
        root = child


def sort(a):
    n = len(a)
    # Build the heap from the bottom up.
    for root in range(n // 2 - 1, -1, -1):
        sift_down(a, root, n)
    # The biggest value is at the top: move it to the end, then repair what's left.
    for end in range(n - 1, 0, -1):
        a.swap(0, end)
        a.mark_sorted(end)
        sift_down(a, 0, end)
