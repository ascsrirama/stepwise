NAME = "Queue"
DESCRIPTION = (
    "First in, first out: like a line at a counter, you join at the back and leave from the front. "
    "Breadth-first search runs on one."
)
COMPLEXITY = {"enqueue": "O(1)", "dequeue": "O(1)", "peek": "O(1)", "space": "O(n)"}
VIEW = "queue"


class Queue:
    """First in, first out. Items join at the back of the line and leave from the front."""

    def __init__(self, line):
        self.line = line

    def enqueue(self, value):
        self.line.push_back(value)

    def dequeue(self):
        return self.line.pop_front()

    def peek(self):
        return self.line.peek_front()

    def __len__(self):
        return len(self.line)


def run(line, values):
    """Enqueue every value, serving the front after every third, then empty the queue."""
    queue = Queue(line)
    for i, value in enumerate(values):
        queue.enqueue(value)
        if i % 3 == 2:
            queue.peek()
            queue.dequeue()
    while len(queue):
        queue.dequeue()
