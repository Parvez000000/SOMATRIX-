import { describe, expect, it } from "vitest";

import { encodeCommand, parseReply, RedisError } from "./redis";

describe("redis protocol", () => {
  it("encodes commands as bulk strings", () => {
    expect(encodeCommand(["SET", "k", 1]).toString()).toBe(
      "*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$1\r\n1\r\n",
    );
    expect(encodeCommand(["ECHO", "é"]).toString()).toBe("*2\r\n$4\r\nECHO\r\n$2\r\né\r\n");
  });

  it("parses every reply type and waits for complete replies", () => {
    expect(parseReply(Buffer.from("+OK\r\n"))?.value).toBe("OK");
    expect(parseReply(Buffer.from(":42\r\n"))?.value).toBe(42);
    expect(parseReply(Buffer.from("$3\r\nabc\r\n"))?.value).toBe("abc");
    expect(parseReply(Buffer.from("$-1\r\n"))?.value).toBeNull();
    expect(parseReply(Buffer.from("*3\r\n:1\r\n:2\r\n$1\r\nx\r\n"))?.value).toEqual([1, 2, "x"]);
    expect(parseReply(Buffer.from("-ERR nope\r\n"))?.value).toBeInstanceOf(RedisError);
    expect(parseReply(Buffer.from("$3\r\nab"))).toBeNull();
    expect(parseReply(Buffer.from("*2\r\n:1\r\n"))).toBeNull();
  });
});
