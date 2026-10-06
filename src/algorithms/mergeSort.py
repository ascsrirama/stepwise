NAME = "Merge Sort"
DESCRIPTION = (
    "Splits the array in half again and again, each half dropping a level, until every "
    "piece is a single bar. Then it merges back up: the smaller of the two front values "
    "rises into the level above each time, until the whole array is back on top, sorted."
)
COMPLEXITY = {"best": "O(n log n)", "average": "O(n log n)", "worst": "O(n log n)", "space": "O(n)"}
STABLE = True


def merge(arr, left, mid, right):
    # Bring the two sorted halves back up a level. L and R are the temp arrays.
    L, R = arr.join(left, mid + 1, right + 1)
    n1 = len(L)
    n2 = len(R)

    i = 0
    j = 0
    k = left

    # Merge the temp arrays back
    # into arr[left..right]
    while i < n1 and j < n2:
        if arr.compare(L[i], R[j]) <= 0:
            arr[k] = L[i]
            i += 1
        else:
            arr[k] = R[j]
            j += 1
        k += 1

    # Copy the remaining elements of L[],
    # if there are any
    while i < n1:
        arr[k] = L[i]
        i += 1
        k += 1

    # Copy the remaining elements of R[],
    # if there are any
    while j < n2:
        arr[k] = R[j]
        j += 1
        k += 1


def mergeSort(arr, left, right):
    if left < right:
        mid = (left + right) // 2

        # The two halves drop down a level and move apart.
        arr.split(left, mid + 1, right + 1)
        mergeSort(arr, left, mid)
        mergeSort(arr, mid + 1, right)
        merge(arr, left, mid, right)


def sort(a):
    mergeSort(a, 0, len(a) - 1)
