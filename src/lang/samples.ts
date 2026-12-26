/** Ready-made programs. "expect" is the last printed line; the tests check it. */
export type Sample = { title: string; topic: string; code: string; expect: string }

export const SAMPLES: Sample[] = [
  {
    title: 'Binary search', topic: 'Searching', expect: 'Found at 6',
    code: `const list = [2, 5, 8, 12, 16, 23, 38, 56, 72, 91]
const target = 38
let low = 0
let high = list.length - 1
let found = -1

while (low <= high) {
  const mid = Math.floor((low + high) / 2)
  if (list[mid] === target) {
    found = mid
    break
  }
  if (list[mid] < target) low = mid + 1
  else high = mid - 1
}
console.log("Found at " + found)`,
  },
  {
    title: 'Two pointers', topic: 'Searching', expect: 'Pair: 4 + 11',
    code: `// Which two numbers add up to the target?
const list = [1, 3, 4, 6, 8, 11, 13]
const target = 15
let left = 0
let right = list.length - 1

while (left < right) {
  const sum = list[left] + list[right]
  if (sum === target) break
  if (sum < target) left++
  else right--
}
console.log("Pair: " + list[left] + " + " + list[right])`,
  },
  {
    title: 'Sliding window', topic: 'Searching', expect: 'Best sum: 16',
    code: `// The largest sum of 3 neighbours
const list = [2, 1, 5, 1, 3, 9, 4, 2]
const size = 3
let sum = 0
let best = 0
let start = 0

for (let end = 0; end < list.length; end++) {
  sum += list[end]
  if (end >= size) {
    sum -= list[start]
    start++
  }
  best = Math.max(best, sum)
}
console.log("Best sum: " + best)`,
  },
  {
    title: 'Bubble sort', topic: 'Sorting', expect: '1 2 4 5 8',
    code: `const list = [5, 1, 4, 2, 8]

for (let end = list.length - 1; end > 0; end--) {
  for (let i = 0; i < end; i++) {
    if (list[i] > list[i + 1]) {
      const held = list[i]
      list[i] = list[i + 1]
      list[i + 1] = held
    }
  }
}
console.log(list.join(" "))`,
  },
  {
    title: 'Insertion sort', topic: 'Sorting', expect: '1 3 4 7 9',
    code: `const list = [7, 3, 9, 1, 4]

for (let i = 1; i < list.length; i++) {
  const value = list[i]
  let j = i - 1
  while (j >= 0 && list[j] > value) {
    list[j + 1] = list[j]
    j--
  }
  list[j + 1] = value
}
console.log(list.join(" "))`,
  },
  {
    title: 'Quick sort', topic: 'Sorting', expect: '1 2 3 5 7 8',
    code: `const list = [7, 2, 8, 1, 5, 3]

function sort(low, high) {
  if (low >= high) return
  const pivot = list[high]
  let edge = low
  for (let i = low; i < high; i++) {
    if (list[i] < pivot) {
      [list[i], list[edge]] = [list[edge], list[i]]
      edge++
    }
  }
  [list[high], list[edge]] = [list[edge], list[high]]
  sort(low, edge - 1)
  sort(edge + 1, high)
}

sort(0, list.length - 1)
console.log(list.join(" "))`,
  },
  {
    title: 'Merge sort', topic: 'Sorting', expect: '1 2 5 6 8 9',
    code: `function sort(list) {
  if (list.length < 2) return list
  const middle = Math.floor(list.length / 2)
  const left = sort(list.slice(0, middle))
  const right = sort(list.slice(middle))
  const merged = []
  while (left.length && right.length) {
    if (left[0] <= right[0]) merged.push(left.shift())
    else merged.push(right.shift())
  }
  return [...merged, ...left, ...right]
}

const sorted = sort([6, 2, 9, 1, 8, 5])
console.log(sorted.join(" "))`,
  },
  {
    title: 'Reverse a linked list', topic: 'Linked lists', expect: '4 3 2 1',
    code: `class Node {
  constructor(value, next) {
    this.value = value
    this.next = next
  }
}
let head = new Node(1, new Node(2, new Node(3, new Node(4, null))))

let previous = null
let current = head
while (current !== null) {
  const following = current.next
  current.next = previous
  previous = current
  current = following
}
head = previous

const values = []
for (let node = head; node; node = node.next) values.push(node.value)
console.log(values.join(" "))`,
  },
  {
    title: 'Slow and fast pointers', topic: 'Linked lists', expect: 'Middle: 3',
    code: `class Node {
  constructor(value, next) {
    this.value = value
    this.next = next
  }
}
let head = null
for (let v = 5; v >= 1; v--) head = new Node(v, head)

let slow = head
let fast = head
while (fast && fast.next) {
  slow = slow.next
  fast = fast.next.next
}
console.log("Middle: " + slow.value)`,
  },
  {
    title: 'Binary search tree', topic: 'Trees', expect: '1 3 4 6 8 10 14',
    code: `class Node {
  constructor(value) {
    this.value = value
    this.left = null
    this.right = null
  }
}

function insert(node, value) {
  if (node === null) return new Node(value)
  if (value < node.value) node.left = insert(node.left, value)
  else node.right = insert(node.right, value)
  return node
}

let root = null
for (const value of [8, 3, 10, 1, 6, 14, 4]) root = insert(root, value)

const order = []
function walk(node) {
  if (node === null) return
  walk(node.left)
  order.push(node.value)
  walk(node.right)
}
walk(root)
console.log(order.join(" "))`,
  },
  {
    title: 'Breadth-first search', topic: 'Graphs', expect: 'A B C D E F',
    code: `const graph = {
  A: ["B", "C"],
  B: ["A", "D"],
  C: ["A", "D", "E"],
  D: ["B", "C", "F"],
  E: ["C"],
  F: ["D"],
}
const queue = ["A"]
const visited = new Set(["A"])
const order = []

while (queue.length > 0) {
  const current = queue.shift()
  order.push(current)
  for (const next of graph[current]) {
    if (!visited.has(next)) {
      visited.add(next)
      queue.push(next)
    }
  }
}
console.log(order.join(" "))`,
  },
  {
    title: 'Depth-first search', topic: 'Graphs', expect: 'A B D C E F',
    code: `const graph = {
  A: ["B", "C"],
  B: ["A", "D"],
  C: ["A", "D", "E"],
  D: ["B", "C", "F"],
  E: ["C"],
  F: ["D"],
}
const visited = new Set()
const order = []

function visit(current) {
  visited.add(current)
  order.push(current)
  for (const next of graph[current]) {
    if (!visited.has(next)) visit(next)
  }
}
visit("A")
console.log(order.join(" "))`,
  },
  {
    title: 'Fibonacci with recursion', topic: 'Recursion', expect: 'fib(5) = 5',
    code: `function fib(n) {
  if (n < 2) return n
  const a = fib(n - 1)
  const b = fib(n - 2)
  return a + b
}
const answer = fib(5)
console.log("fib(5) = " + answer)`,
  },
  {
    title: 'Longest common subsequence', topic: 'Dynamic programming', expect: 'Length: 4',
    code: `const a = "BOARD"
const b = "BROAD"
const dp = []
for (let i = 0; i <= a.length; i++) dp.push(new Array(b.length + 1).fill(0))

for (let i = 1; i <= a.length; i++) {
  for (let j = 1; j <= b.length; j++) {
    if (a[i - 1] === b[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1
    else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1])
  }
}
console.log("Length: " + dp[a.length][b.length])`,
  },
  {
    title: 'Matching brackets', topic: 'Stacks', expect: 'Balanced: true',
    code: `const text = "{[()]}()"
const pairs = { ")": "(", "]": "[", "}": "{" }
const stack = []
let balanced = true

for (const mark of text) {
  if (mark in pairs) {
    if (stack.pop() !== pairs[mark]) {
      balanced = false
      break
    }
  } else {
    stack.push(mark)
  }
}
if (stack.length > 0) balanced = false
console.log("Balanced: " + balanced)`,
  },
  {
    title: 'Count letters', topic: 'Maps', expect: 'Most common: s',
    code: `const text = "mississippis"
const counts = new Map()
for (const letter of text) {
  counts.set(letter, (counts.get(letter) ?? 0) + 1)
}

let best = ""
for (const [letter, count] of counts) {
  if (best === "" || count > counts.get(best)) best = letter
}
console.log("Most common: " + best)`,
  },
]
