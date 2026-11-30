NAME = "Depth-first search"
DESCRIPTION = (
    "Dives down one corridor as far as it can go, and only backs up to try another branch at a dead end. "
    "It finds a way to the goal, but usually not the shortest one."
)
COMPLEXITY = {"best": "O(1)", "average": "O(V + E)", "worst": "O(V + E)", "space": "O(V)"}
SHORTEST = False


def search(g):
    # The frontier is a stack: the newest cell found is explored first.
    stack = [g.start]
    came_from = {g.start: None}
    visited = set()
    g.discover(g.start)

    while stack:
        cell = stack.pop()
        if cell in visited:
            continue
        visited.add(cell)
        g.visit(cell)
        if cell == g.goal:
            return g.path_from(came_from)

        for nxt in g.neighbors(cell):
            if nxt not in visited:
                came_from[nxt] = cell
                g.discover(nxt)
                stack.append(nxt)

    return None
