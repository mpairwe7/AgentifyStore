export class HoconSyntaxError extends Error {
  readonly line: number;
  readonly column: number;

  constructor(message: string, line: number, column: number) {
    super(`HOCON syntax error at ${line}:${column}: ${message}`);
    this.name = 'HoconSyntaxError';
    this.line = line;
    this.column = column;
  }
}

class HoconParser {
  private readonly src: string;
  private pos = 0;
  private line = 1;
  private col = 1;

  constructor(source: string) {
    this.src = source;
  }

  parse(): unknown {
    this.skipTrivia();
    if (this.isAtEnd()) {
      throw this.error('Unexpected end of input');
    }

    const value = this.peek() === '{' || this.peek() === '['
      ? this.parseValue()
      : this.parseObjectBody(false);

    this.skipTrivia();
    if (!this.isAtEnd()) {
      throw this.error(`Unexpected token '${this.peek()}'`);
    }
    return value;
  }

  private parseValue(): unknown {
    this.skipTrivia();
    if (this.isAtEnd()) {
      throw this.error('Expected value');
    }

    const ch = this.peek();
    if (ch === '{') return this.parseObject();
    if (ch === '[') return this.parseArray();
    if (ch === '"') {
      if (this.startsWith('"""')) {
        return this.parseMultilineString();
      }
      return this.parseQuotedString();
    }
    return this.parseLiteralOrUnquotedString();
  }

  private parseObject(): Record<string, unknown> {
    this.expect('{');
    return this.parseObjectBody(true);
  }

  private parseObjectBody(expectClosingBrace: boolean): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    this.skipTrivia();

    while (!this.isAtEnd()) {
      this.skipTrivia();
      if (this.peek() === '}') {
        if (!expectClosingBrace) {
          throw this.error('Unexpected closing brace');
        }
        this.advance();
        return result;
      }

      const key = this.parseKey();
      this.skipTrivia();

      const sep = this.peek();
      if (sep === ':' || sep === '=') {
        this.advance();
      } else if (sep !== '{') {
        throw this.error(`Expected ':', '=', or '{' after key '${key}'`);
      }

      const value = this.parseValue();
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw this.error(`Forbidden key '${key}'`);
      }
      result[key] = value;

      this.skipTrivia(false);
      if (this.peek() === ',') {
        this.advance();
      }
      this.skipTrivia();
    }

    if (expectClosingBrace) {
      throw this.error("Expected '}' before end of input");
    }
    return result;
  }

  private parseArray(): unknown[] {
    this.expect('[');
    const items: unknown[] = [];
    this.skipTrivia();

    while (!this.isAtEnd()) {
      this.skipTrivia();
      if (this.peek() === ']') {
        this.advance();
        return items;
      }

      items.push(this.parseValue());
      this.skipTrivia(false);
      if (this.peek() === ',') {
        this.advance();
      }
      this.skipTrivia();
    }

    throw this.error("Expected ']' before end of input");
  }

  private parseKey(): string {
    if (this.peek() === '"') {
      return this.parseQuotedString();
    }
    const start = this.pos;
    while (!this.isAtEnd()) {
      const ch = this.peek();
      if (/[A-Za-z0-9_.\-$]/.test(ch)) {
        this.advance();
      } else {
        break;
      }
    }
    if (this.pos === start) {
      throw this.error(`Expected object key, found '${this.peek()}'`);
    }
    return this.src.slice(start, this.pos);
  }

  private parseQuotedString(): string {
    this.expect('"');
    let out = '';
    while (!this.isAtEnd()) {
      const next = this.peek();
      if (next === '\n' || next === '\r') {
        throw this.error('Unterminated string literal');
      }
      const ch = this.advance();
      if (ch === '"') return out;
      if (ch === '\\') {
        if (this.isAtEnd()) {
          throw this.error('Unterminated escape sequence');
        }
        const esc = this.advance();
        switch (esc) {
          case '"': out += '"'; break;
          case '\\': out += '\\'; break;
          case '/': out += '/'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'n': out += '\n'; break;
          case 'r': out += '\r'; break;
          case 't': out += '\t'; break;
          case 'u': {
            const hex = this.src.slice(this.pos, this.pos + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              throw this.error(`Invalid unicode escape '\\u${hex}'`);
            }
            for (let i = 0; i < 4; i += 1) this.advance();
            out += String.fromCharCode(Number.parseInt(hex, 16));
            break;
          }
          default:
            throw this.error(`Invalid escape sequence '\\${esc}'`);
        }
      } else {
        out += ch;
      }
    }
    throw this.error('Unterminated string literal');
  }

  private parseMultilineString(): string {
    this.advance();
    this.advance();
    this.advance();
    const start = this.pos;

    while (!this.isAtEnd()) {
      if (this.startsWith('"""')) {
        const end = this.pos;
        this.advance();
        this.advance();
        this.advance();
        while (!this.isAtEnd() && this.peek() === '"') {
          this.advance();
        }
        const trailingQuotes = this.pos - end - 3;
        return this.src.slice(start, end + trailingQuotes).trim();
      }
      this.advance();
    }
    throw this.error('Unterminated multiline string literal');
  }

  private parseLiteralOrUnquotedString(): unknown {
    const start = this.pos;
    while (!this.isAtEnd()) {
      const ch = this.peek();
      if (
        ch === ',' ||
        ch === '}' ||
        ch === ']' ||
        ch === '\n' ||
        ch === '\r' ||
        ch === '#' ||
        (ch === '/' && this.src[this.pos + 1] === '/')
      ) {
        break;
      }
      this.advance();
    }

    const raw = this.src.slice(start, this.pos).trim();
    if (raw.length === 0) {
      throw this.error(`Unexpected token '${this.peek()}'`);
    }
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    if (raw === 'null') return null;
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) {
      const num = Number(raw);
      if (Number.isFinite(num)) return num;
    }
    return raw;
  }

  private skipTrivia(includeNewlines = true): void {
    while (!this.isAtEnd()) {
      const ch = this.peek();
      if (ch === ' ' || ch === '\t' || (includeNewlines && (ch === '\n' || ch === '\r'))) {
        this.advance();
        continue;
      }
      if (ch === '#' || (ch === '/' && this.src[this.pos + 1] === '/')) {
        while (!this.isAtEnd() && this.peek() !== '\n') {
          this.advance();
        }
        continue;
      }
      break;
    }
  }

  private expect(expected: string): void {
    const actual = this.peek();
    if (actual !== expected) {
      throw this.error(`Expected '${expected}', found '${actual || 'EOF'}'`);
    }
    this.advance();
  }

  private startsWith(prefix: string): boolean {
    return this.src.startsWith(prefix, this.pos);
  }

  private peek(): string {
    return this.src[this.pos] ?? '';
  }

  private advance(): string {
    const ch = this.src[this.pos] ?? '';
    this.pos += 1;
    if (ch === '\n') {
      this.line += 1;
      this.col = 1;
    } else {
      this.col += 1;
    }
    return ch;
  }

  private isAtEnd(): boolean {
    return this.pos >= this.src.length;
  }

  private error(message: string): HoconSyntaxError {
    return new HoconSyntaxError(message, this.line, this.col);
  }
}

export function parseHocon(source: string): unknown {
  return new HoconParser(source).parse();
}
