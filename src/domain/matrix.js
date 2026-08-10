const IDENTITY = Object.freeze([1, 0, 0, 1, 0, 0]);

function multiply(left, right) {
  const [a1, b1, c1, d1, e1, f1] = left;
  const [a2, b2, c2, d2, e2, f2] = right;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

function point(matrix, x, y) {
  const [a, b, c, d, e, f] = matrix;
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

class MatrixStack {
  constructor() {
    this.current = [...IDENTITY];
    this.stack = [];
  }

  save() {
    this.stack.push([...this.current]);
  }

  restore() {
    if (this.stack.length) this.current = this.stack.pop();
  }

  transform(matrix) {
    this.current = multiply(this.current, matrix);
  }

  imageBounds() {
    const points = [
      point(this.current, 0, 0),
      point(this.current, 1, 0),
      point(this.current, 0, 1),
      point(this.current, 1, 1),
    ];
    const xs = points.map(({ x }) => x);
    const ys = points.map(({ y }) => y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    return {
      x: minX,
      y: minY,
      width: Math.max(...xs) - minX,
      height: Math.max(...ys) - minY,
    };
  }
}

module.exports = { IDENTITY, MatrixStack, multiply, point };
