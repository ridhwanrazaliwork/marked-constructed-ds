# K-means iteration — worked notes

## Objective and update rule

K-means partitions n observations into k clusters. Its objective is to minimise the sum of squared Euclidean distances from each point to the centroid of its assigned cluster.

One iteration has two steps. First assign every point to the nearest current centroid. Then update each centroid to the mean of the points now assigned to it. Repeat these two steps until the assignments stop changing, or until a chosen stopping condition is reached.

## Worked example 1

Five points have coordinates D1 = (1, 1), D2 = (1, 3), D3 = (8, 2), D4 = (9, 3), D5 = (8, 4). There are k = 2 clusters. The initial centroids are C1 = (1, 2) and C2 = (9, 2).

D1 and D2 are closer to C1, while D3, D4 and D5 are closer to C2. So the assignment is C1 = {D1, D2}, C2 = {D3, D4, D5}. The updated C1 is still (1, 2), the mean of D1 and D2. The updated C2 is ((8 + 9 + 8) / 3, (2 + 3 + 4) / 3) = (8.33, 3).

## Worked example 2

Before an iteration, the assignment was C1 = {D2, D3, D5} and C2 = {D1, D4}. After each point is reassigned to its nearest centroid, the new assignment is C1 = {D1, D2, D4} and C2 = {D3, D5}. The next step is to calculate new centroids as the means of the points in each cluster, then repeat the process.

## Common mistakes

The centroid is the arithmetic mean of the points in a cluster, not the medoid. Changing the initial centroids can change the clustering that the algorithm converges to. The algorithm is iterative: one assignment step is not the final answer.
