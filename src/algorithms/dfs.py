NAME = "Depth-first search"
DESCRIPTION = (
    "Dives down one route as far as it can, backing up only at dead ends. "
    "It finds a way to the goal, but usually not the shortest."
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
