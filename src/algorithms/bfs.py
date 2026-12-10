from collections import deque

NAME = "Breadth-first search"
DESCRIPTION = (
    "Explores in rings: everything one step from the start turns grey, then everything two steps away, "
    "and so on. Because it spreads out evenly, the first time it reaches the goal is by the shortest route."
)
COMPLEXITY = {"best": "O(1)", "average": "O(V + E)", "worst": "O(V + E)", "space": "O(V)"}
SHORTEST = True


def search(g):
    # The frontier is a queue: the oldest cell found is explored first.
    frontier = deque([g.start])
    came_from = {g.start: None}
    g.discover(g.start)

    while frontier:
        cell = frontier.popleft()
        g.visit(cell)
        if cell == g.goal:
            return g.path_from(came_from)

        for nxt in g.neighbors(cell):
            if nxt not in came_from:
                came_from[nxt] = cell
                g.discover(nxt)
                frontier.append(nxt)

    return None
