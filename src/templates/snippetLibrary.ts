import type { LanguageId } from '../shared/traceSchema';

export interface CodeTemplate {
  id: string;
  category: 'Data Structures' | 'Algorithms' | 'Memory & Pointers';
  title: string;
  description: string;
  language: LanguageId;
  code: string;
  stdin?: string;
}

export const SNIPPET_LIBRARY: CodeTemplate[] = [
  {
    id: 'cpp-ll-insert',
    category: 'Data Structures',
    title: 'Linked List Insertion (C++)',
    description: 'Allocate newNode, traverse to target index, link newNode->next, and rewire curr->next.',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;

struct Node {
    int data;
    Node* next;
    Node(int val) : data(val), next(nullptr) {}
};

int main() {
    Node* head = new Node(10);
    head->next = new Node(20);
    head->next->next = new Node(40);

    // Insert 30 after node 20
    Node* curr = head;
    while (curr != nullptr && curr->data != 20) {
        curr = curr->next;
    }

    if (curr != nullptr) {
        Node* newNode = new Node(30);
        newNode->next = curr->next;
        curr->next = newNode;
    }

    Node* p = head;
    while (p != nullptr) {
        cout << p->data << " ";
        p = p->next;
    }
    cout << endl;
    return 0;
}`
  },
  {
    id: 'py-ll-insert',
    category: 'Data Structures',
    title: 'Linked List Insertion (Python)',
    description: 'Step-by-step node allocation and pointer relinking in Python.',
    language: 'python',
    code: `class Node:
    def __init__(self, val):
        self.val = val
        self.next = None

head = Node(10)
head.next = Node(20)
head.next.next = Node(40)

curr = head
while curr is not None and curr.val != 20:
    curr = curr.next

if curr is not None:
    new_node = Node(30)
    new_node.next = curr.next
    curr.next = new_node

p = head
while p is not None:
    print(p.val, end=" ")
    p = p.next
print()`
  },
  {
    id: 'py-array-swap',
    category: 'Data Structures',
    title: 'Array Updates (Python)',
    description: 'Follow array reads, swaps, and writes one step at a time.',
    language: 'python',
    code: `values = [8, 3, 6, 1]

for i in range(len(values) - 1):
    if values[i] > values[i + 1]:
        values[i], values[i + 1] = values[i + 1], values[i]

print(values)`
  },
  {
    id: 'c-ll-reverse',
    category: 'Memory & Pointers',
    title: 'In-Place List Reversal (C)',
    description: 'Classic prev / curr / nextTemp three-pointer linked list reversal.',
    language: 'c',
    code: `#include <stdio.h>
#include <stdlib.h>

typedef struct Node {
    int data;
    struct Node* next;
} Node;

Node* makeNode(int v) {
    Node* n = (Node*)malloc(sizeof(Node));
    n->data = v;
    n->next = NULL;
    return n;
}

int main() {
    Node* head = makeNode(1);
    head->next = makeNode(2);
    head->next->next = makeNode(3);
    head->next->next->next = makeNode(4);

    Node* prev = NULL;
    Node* curr = head;
    while (curr != NULL) {
        Node* nextTemp = curr->next;
        curr->next = prev;
        prev = curr;
        curr = nextTemp;
    }
    head = prev;

    for (Node* p = head; p != NULL; p = p->next) {
        printf("%d ", p->data);
    }
    printf("\\n");
    return 0;
}`
  },
  {
    id: 'cpp-bst',
    category: 'Data Structures',
    title: 'Binary Search Tree Insert (C++)',
    description: 'Recursive BST insertion showing call tree and pointer tree growth.',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;

struct TreeNode {
    int val;
    TreeNode* left;
    TreeNode* right;
    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
};

TreeNode* insert(TreeNode* root, int key) {
    if (!root) return new TreeNode(key);
    if (key < root->val) root->left = insert(root->left, key);
    else if (key > root->val) root->right = insert(root->right, key);
    return root;
}

int main() {
    TreeNode* root = nullptr;
    int vals[] = {50, 30, 70, 20, 40, 60, 80};
    for (int v : vals) {
        root = insert(root, v);
    }
    cout << "Root: " << root->val << endl;
    return 0;
}`
  },
  {
    id: 'py-quicksort',
    category: 'Algorithms',
    title: 'QuickSort + Partition (Python)',
    description: 'Follow in-place array updates and recursive calls.',
    language: 'python',
    code: `# @spec bars
def partition(values, low, high):
    pivot = values[high]
    i = low - 1
    for j in range(low, high):
        if values[j] <= pivot:
            i += 1
            values[i], values[j] = values[j], values[i]
    values[i + 1], values[high] = values[high], values[i + 1]
    return i + 1

def quick_sort(values, low, high):
    if low < high:
        pivot_index = partition(values, low, high)
        quick_sort(values, low, pivot_index - 1)
        quick_sort(values, pivot_index + 1, high)

values = [38, 27, 43, 3, 9, 82, 10]
quick_sort(values, 0, len(values) - 1)
print("Sorted:", values)`
  },
  {
    id: 'py-dp-lcs',
    category: 'Algorithms',
    title: '2D DP: Longest Common Subseq (Python)',
    description: 'Watch the 2D DP table fill cell-by-cell with step diffs.',
    language: 'python',
    code: `# @spec matrix
a = "ABCBD"
b = "BDCAB"
m, n = len(a), len(b)
dp = [[0] * (n + 1) for _ in range(m + 1)]

for i in range(1, m + 1):
    for j in range(1, n + 1):
        if a[i - 1] == b[j - 1]:
            dp[i][j] = dp[i - 1][j - 1] + 1
        else:
            dp[i][j] = max(dp[i - 1][j], dp[i][j - 1])

print("LCS length:", dp[m][n])`
  },
  {
    id: 'py-graph-bfs',
    category: 'Algorithms',
    title: 'Graph BFS Traversal (Python)',
    description: 'Adjacency list graph + BFS queue + visited set.',
    language: 'python',
    code: `from collections import deque

adj = {
    0: [1, 2],
    1: [3, 4],
    2: [4],
    3: [5],
    4: [5],
    5: []
}

visited = set([0])
q = deque([0])
order = []

while q:
    node = q.popleft()
    order.append(node)
    for nxt in adj[node]:
        if nxt not in visited:
            visited.add(nxt)
            q.append(nxt)

print("BFS:", order)`
  },
  {
    id: 'cpp-stack-queue',
    category: 'Data Structures',
    title: 'STL Stack & Vector (C++)',
    description: 'Inspect C++ STL std::vector and std::stack push/pop operations.',
    language: 'cpp',
    code: `#include <iostream>
#include <vector>
#include <stack>
using namespace std;

int main() {
    vector<int> nums = {4, 5, 2, 10, 8};
    stack<int> st;

    for (int x : nums) {
        while (!st.empty() && st.top() > x) {
            st.pop();
        }
        st.push(x);
    }

    cout << "Stack size: " << st.size() << endl;
    return 0;
}`
  }
];
