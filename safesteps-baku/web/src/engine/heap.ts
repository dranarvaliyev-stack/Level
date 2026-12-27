/** Binary min-heap over typed arrays: keys are costs, values are state numbers. */
export class Heap {
  private k = new Float64Array(1 << 14);
  private v = new Uint32Array(1 << 14);
  size = 0;
  push(key: number, value: number) {
    if (this.size === this.k.length) {
      const k = new Float64Array(this.size * 2), v = new Uint32Array(this.size * 2);
      k.set(this.k); v.set(this.v); this.k = k; this.v = v;
    }
    let i = this.size++;
    const { k, v } = this;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = value;
  }
  get top() { return this.k[0]; }
  pop(): number {
    const { k, v } = this, out = v[0], key = k[--this.size], value = v[this.size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && k[c + 1] < k[c]) c++;
      if (k[c] >= key) break;
      k[i] = k[c]; v[i] = v[c]; i = c;
    }
    k[i] = key; v[i] = value;
    return out;
  }
}
