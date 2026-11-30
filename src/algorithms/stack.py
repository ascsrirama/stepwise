NAME = "Stack"
DESCRIPTION = (
    "Last in, first out: like a pile of plates, you add to the top and take from the top. "
    "Depth-first search runs on one."
)
COMPLEXITY = {"push": "O(1)", "pop": "O(1)", "peek": "O(1)", "space": "O(n)"}
VIEW = "stack"


class Stack:
    """Last in, first out. The top of the stack is the back end of the line."""

    def __init__(self, line):
        self.line = line

    def push(self, value):
        self.line.push_back(value)

    def pop(self):
        return self.line.pop_back()

    def peek(self):
        return self.line.peek_back()

    def __len__(self):
        return len(self.line)


def run(line, values):
    """Push every value, taking one back off after every third, then empty the stack."""
    stack = Stack(line)
    for i, value in enumerate(values):
        stack.push(value)
        if i % 3 == 2:
            stack.peek()
            stack.pop()
    while len(stack):
        stack.pop()
