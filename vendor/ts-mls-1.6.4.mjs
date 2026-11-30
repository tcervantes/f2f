var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod2) => function __require2() {
  try {
    return mod2 || (0, cb[__getOwnPropNames(cb)[0]])((mod2 = { exports: {} }).exports, mod2), mod2.exports;
  } catch (e) {
    throw mod2 = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod2, isNodeMode, target) => (target = mod2 != null ? __create(__getProtoOf(mod2)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod2 || !mod2.__esModule ? __defProp(target, "default", { value: mod2, enumerable: true }) : target,
  mod2
));

// unsupported:crypto
var require_crypto = __commonJS({
  "unsupported:crypto"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@hpke/chacha20poly1305
var require_chacha20poly1305 = __commonJS({
  "unsupported:@hpke/chacha20poly1305"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@noble/ciphers/chacha.js
var require_chacha = __commonJS({
  "unsupported:@noble/ciphers/chacha.js"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@hpke/dhkem-x448
var require_dhkem_x448 = __commonJS({
  "unsupported:@hpke/dhkem-x448"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@hpke/ml-kem
var require_ml_kem = __commonJS({
  "unsupported:@hpke/ml-kem"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@hpke/hybridkem-x-wing
var require_hybridkem_x_wing = __commonJS({
  "unsupported:@hpke/hybridkem-x-wing"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@noble/curves/ed25519.js
var require_ed25519 = __commonJS({
  "unsupported:@noble/curves/ed25519.js"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@noble/curves/ed448.js
var require_ed448 = __commonJS({
  "unsupported:@noble/curves/ed448.js"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@noble/curves/nist.js
var require_nist = __commonJS({
  "unsupported:@noble/curves/nist.js"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// unsupported:@noble/post-quantum/ml-dsa.js
var require_ml_dsa = __commonJS({
  "unsupported:@noble/post-quantum/ml-dsa.js"() {
    throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");
  }
});

// ts-mls/src/codec/tlsDecoder.ts
function decodeExact(decoder, bytes) {
  const result = decoder(bytes, 0);
  return result?.[1] === bytes.length ? result[0] : void 0;
}
function mapDecoder(dec, f) {
  return (b, offset) => {
    const x = dec(b, offset);
    if (x !== void 0) {
      const [t, l] = x;
      return [f(t), l];
    }
  };
}
function mapDecodersOption(decoders, f) {
  return (b, offset) => {
    const initial = mapDecoders(decoders, f)(b, offset);
    if (initial === void 0) return void 0;
    else {
      const [r, len] = initial;
      return r !== void 0 ? [r, len] : void 0;
    }
  };
}
function mapDecoders(decoders, f) {
  return (b, offset) => {
    const result = decoders.reduce(
      (acc, decoder) => {
        if (!acc) return void 0;
        const decoded = decoder(b, acc.offset);
        if (!decoded) return void 0;
        const [value, length] = decoded;
        return {
          values: [...acc.values, value],
          offset: acc.offset + length,
          totalLength: acc.totalLength + length
        };
      },
      { values: [], offset, totalLength: 0 }
    );
    if (!result) return;
    return [f(...result.values), result.totalLength];
  };
}
function mapDecoderOption(dec, f) {
  return (b, offset) => {
    const x = dec(b, offset);
    if (x !== void 0) {
      const [t, l] = x;
      const u = f(t);
      return u !== void 0 ? [u, l] : void 0;
    }
  };
}
function flatMapDecoder(dec, f) {
  return flatMapDecoderAndMap(dec, f, (_t, u) => u);
}
function orDecoder(decT, decU) {
  return (b, offset) => {
    const t = decT(b, offset);
    return t ? t : decU(b, offset);
  };
}
function flatMapDecoderAndMap(dec, f, g) {
  return (b, offset) => {
    const decodedT = dec(b, offset);
    if (decodedT !== void 0) {
      const [t, len] = decodedT;
      const decoderU = f(t);
      const decodedU = decoderU(b, offset + len);
      if (decodedU !== void 0) {
        const [u, len2] = decodedU;
        return [g(t, u), len + len2];
      }
    }
  };
}
function succeedDecoder(t) {
  return () => [t, 0];
}
function failDecoder() {
  return () => void 0;
}

// ts-mls/src/codec/tlsEncoder.ts
function encode(enc) {
  return (t) => {
    const [len, write] = enc(t);
    const buf = new ArrayBuffer(len);
    write(0, buf);
    return new Uint8Array(buf);
  };
}
function contramapBufferEncoder(enc, f) {
  return (u) => enc(f(u));
}
function contramapBufferEncoders(encoders, toTuple) {
  return (value) => {
    const values = toTuple(value);
    let totalLength = 0;
    let writeTotal = (_offset, _buffer) => {
    };
    for (let i = 0; i < encoders.length; i++) {
      const [len, write] = encoders[i](values[i]);
      const oldFunc = writeTotal;
      const currentLen = totalLength;
      writeTotal = (offset, buffer) => {
        oldFunc(offset, buffer);
        write(offset + currentLen, buffer);
      };
      totalLength += len;
    }
    return [totalLength, writeTotal];
  };
}
function composeBufferEncoders(encoders) {
  return (values) => contramapBufferEncoders(encoders, (t) => t)(values);
}
var encVoid = [0, () => {
}];

// ts-mls/src/mlsError.ts
var MlsError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "MlsError";
  }
};
var ValidationError = class extends MlsError {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
};
var UnavailableGenerationError = class extends ValidationError {
  constructor(leafIndex) {
    super("Desired gen in the past");
    this.leafIndex = leafIndex;
    this.name = "UnavailableGenerationError";
  }
  leafIndex;
};
var CodecError = class extends MlsError {
  constructor(message) {
    super(message);
    this.name = "CodecError";
  }
};
var UsageError = class extends MlsError {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
};
var DependencyError = class extends MlsError {
  constructor(message) {
    super(message);
    this.name = "DependencyError";
  }
};
var CryptoVerificationError = class extends MlsError {
  constructor(message) {
    super(message);
    this.name = "CryptoVerificationError";
  }
};
var CryptoError = class extends MlsError {
  constructor(message) {
    super(message);
    this.name = "CryptoError";
  }
};
var InternalError = class extends MlsError {
  constructor(message) {
    super(`This error should never occur, if you see this please submit a bug report. Message: ${message}`);
    this.name = "InternalError";
  }
};

// ts-mls/src/util/byteArray.ts
function bytesToArrayBuffer(b) {
  if (b.buffer instanceof ArrayBuffer) {
    if (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength) {
      return b.buffer;
    }
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  } else {
    const ab = new ArrayBuffer(b.byteLength);
    const arr = new Uint8Array(ab);
    arr.set(b, 0);
    return ab;
  }
}
function toBufferSource(b) {
  if (b.buffer instanceof ArrayBuffer) return b;
  const ab = new ArrayBuffer(b.byteLength);
  const arr = new Uint8Array(ab);
  arr.set(b, 0);
  return ab;
}
function bytesToBase64(bytes) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  } else {
    let binary = "";
    bytes.forEach((b) => binary += String.fromCharCode(b));
    return globalThis.btoa(binary);
  }
}
function base64ToBytes(base64) {
  if (typeof Buffer !== "undefined") {
    return Uint8Array.from(Buffer.from(base64, "base64"));
  } else {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
}
function concatUint8Arrays(a, b) {
  const result = new Uint8Array(a.length + b.length);
  result.set(a, 0);
  result.set(b, a.length);
  return result;
}
function zeroOutUint8Array(buf) {
  crypto.getRandomValues(buf);
  for (let i = 0; i < buf.length; i++) {
    buf[i] ^= buf[i];
  }
}

// ts-mls/src/codec/number.ts
var uint8Encoder = (n) => [
  1,
  (offset, buffer) => {
    const view = new DataView(buffer);
    view.setUint8(offset, n);
  }
];
var encodeUint8 = encode(uint8Encoder);
var decodeUint8 = (b, offset) => {
  const value = b.at(offset);
  return value !== void 0 ? [value, 1] : void 0;
};
var uint16Encoder = (n) => [
  2,
  (offset, buffer) => {
    const view = new DataView(buffer);
    view.setUint16(offset, n);
  }
];
var encodeUint16 = encode(uint16Encoder);
var decodeUint16 = (b, offset) => {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    return [view.getUint16(offset), 2];
  } catch (e) {
    return void 0;
  }
};
var uint32Encoder = (n) => [
  4,
  (offset, buffer) => {
    const view = new DataView(buffer);
    view.setUint32(offset, n);
  }
];
var encodeUint32 = encode(uint32Encoder);
var decodeUint32 = (b, offset) => {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    return [view.getUint32(offset), 4];
  } catch (e) {
    return void 0;
  }
};
var uint64Encoder = (n) => [
  8,
  (offset, buffer) => {
    const view = new DataView(buffer);
    view.setBigUint64(offset, n);
  }
];
var encodeUint64 = encode(uint64Encoder);
var decodeUint64 = (b, offset) => {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    return [view.getBigUint64(offset), 8];
  } catch (e) {
    return void 0;
  }
};

// ts-mls/src/codec/variableLength.ts
var varLenDataEncoder = (data) => {
  const [len, write] = lengthEncoder(data.length);
  return [
    len + data.length,
    (offset, buffer) => {
      write(offset, buffer);
      const view = new Uint8Array(buffer);
      view.set(data, offset + len);
    }
  ];
};
function lengthEncoder(len) {
  if (len < 64) {
    return [
      1,
      (offset, buffer) => {
        const view = new DataView(buffer);
        view.setUint8(offset, len & 63);
      }
    ];
  } else if (len < 16384) {
    return [
      2,
      (offset, buffer) => {
        const view = new DataView(buffer);
        view.setUint8(offset, len >> 8 & 63 | 64);
        view.setUint8(offset + 1, len & 255);
      }
    ];
  } else if (len < 1073741824) {
    return [
      4,
      (offset, buffer) => {
        const view = new DataView(buffer);
        view.setUint8(offset, len >> 24 & 63 | 128);
        view.setUint8(offset + 1, len >> 16 & 255);
        view.setUint8(offset + 2, len >> 8 & 255);
        view.setUint8(offset + 3, len & 255);
      }
    ];
  } else {
    throw new CodecError("Length too large to encode (max is 2^30 - 1)");
  }
}
function determineLength(data, offset = 0) {
  if (offset >= data.length) {
    throw new CodecError("Offset beyond buffer");
  }
  const firstByte = data[offset];
  const prefix = firstByte >> 6;
  if (prefix === 0) {
    return { length: firstByte & 63, lengthFieldSize: 1 };
  } else if (prefix === 1) {
    if (offset + 2 > data.length) throw new CodecError("Incomplete 2-byte length");
    return { length: (firstByte & 63) << 8 | data[offset + 1], lengthFieldSize: 2 };
  } else if (prefix === 2) {
    if (offset + 4 > data.length) throw new CodecError("Incomplete 4-byte length");
    return {
      length: (firstByte & 63) << 24 | data[offset + 1] << 16 | data[offset + 2] << 8 | data[offset + 3],
      lengthFieldSize: 4
    };
  } else {
    throw new CodecError("8-byte length not supported in this implementation");
  }
}
var decodeVarLenData = (buf, offset) => {
  if (offset >= buf.length) {
    throw new CodecError("Offset beyond buffer");
  }
  const { length, lengthFieldSize } = determineLength(buf, offset);
  if (lengthFieldSize === 2 && length < 64 || lengthFieldSize === 4 && length < 16384) {
    throw new CodecError("Variable-length vector uses a non-minimal length encoding");
  }
  const totalBytes = lengthFieldSize + length;
  if (offset + totalBytes > buf.length) {
    throw new CodecError("Data length exceeds buffer");
  }
  const data = buf.subarray(offset + lengthFieldSize, offset + totalBytes);
  return [data, totalBytes];
};
function varLenTypeEncoder(enc) {
  return (data) => {
    let totalLength = 0;
    let writeTotal = (_offset, _buffer) => {
    };
    for (let i = 0; i < data.length; i++) {
      const [len, write] = enc(data[i]);
      const oldFunc = writeTotal;
      const currentLen = totalLength;
      writeTotal = (offset, buffer) => {
        oldFunc(offset, buffer);
        write(offset + currentLen, buffer);
      };
      totalLength += len;
    }
    const [headerLength, writeLength] = lengthEncoder(totalLength);
    return [
      headerLength + totalLength,
      (offset, buffer) => {
        writeLength(offset, buffer);
        writeTotal(offset + headerLength, buffer);
      }
    ];
  };
}
function decodeVarLenType(dec) {
  return (b, offset) => {
    const d = decodeVarLenData(b, offset);
    if (d === void 0) return;
    const [totalBytes, totalLength] = d;
    let cursor = 0;
    const result = [];
    while (cursor < totalBytes.length) {
      const item = dec(totalBytes, cursor);
      if (item === void 0) return void 0;
      const [value, len] = item;
      if (len <= 0 || cursor + len > totalBytes.length) return void 0;
      result.push(value);
      cursor += len;
    }
    return [result, totalLength];
  };
}
function base64RecordEncoder(valueEncoder) {
  const entryEncoder = contramapBufferEncoders(
    [contramapBufferEncoder(varLenDataEncoder, base64ToBytes), valueEncoder],
    ([key, value]) => [key, value]
  );
  return contramapBufferEncoders([varLenTypeEncoder(entryEncoder)], (record) => [Object.entries(record)]);
}
function decodeBase64Record(decodeValue) {
  return mapDecoder(
    decodeVarLenType(
      mapDecoders([mapDecoder(decodeVarLenData, bytesToBase64), decodeValue], (key, value) => [key, value])
    ),
    (entries) => {
      const record = {};
      for (const [key, value] of entries) {
        record[key] = value;
      }
      return record;
    }
  );
}
function numberRecordEncoder(numberEncoder, valueEncoder) {
  const entryEncoder = contramapBufferEncoders(
    [numberEncoder, valueEncoder],
    ([key, value]) => [key, value]
  );
  return contramapBufferEncoder(
    varLenTypeEncoder(entryEncoder),
    (record) => Object.entries(record).map(([key, value]) => [Number(key), value])
  );
}
function decodeNumberRecord(decodeNumber, decodeValue) {
  return mapDecoder(
    decodeVarLenType(mapDecoders([decodeNumber, decodeValue], (key, value) => [key, value])),
    (entries) => {
      const record = {};
      for (const [key, value] of entries) {
        record[key] = value;
      }
      return record;
    }
  );
}
function bigintMapEncoder(valueEncoder) {
  const entryEncoder = contramapBufferEncoders(
    [uint64Encoder, valueEncoder],
    ([key, value]) => [key, value]
  );
  return contramapBufferEncoder(varLenTypeEncoder(entryEncoder), (map) => Array.from(map.entries()));
}
function decodeBigintMap(decodeValue) {
  return mapDecoder(
    decodeVarLenType(mapDecoders([decodeUint64, decodeValue], (key, value) => [key, value])),
    (entries) => new Map(entries)
  );
}

// ts-mls/src/crypto/hash.ts
function refhash(label, value, h) {
  return h.digest(encodeRefHash(label, value));
}
function encodeRefHash(label, value) {
  const labelBytes = new TextEncoder().encode(label);
  const enc = composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]);
  return encode(enc)([labelBytes, value]);
}

// ts-mls/src/codec/optional.ts
function optionalEncoder(encodeT) {
  return (t) => {
    if (t) {
      const [len, write] = encodeT(t);
      return [
        len + 1,
        (offset, buffer) => {
          const view = new DataView(buffer);
          view.setUint8(offset, 1);
          write(offset + 1, buffer);
        }
      ];
    } else {
      return [
        1,
        (offset, buffer) => {
          const view = new DataView(buffer);
          view.setUint8(offset, 0);
        }
      ];
    }
  };
}
function decodeOptional(decodeT) {
  return (b, offset) => {
    const presenceOctet = decodeUint8(b, offset)?.[0];
    if (presenceOctet === 1) {
      const result = decodeT(b, offset + 1);
      return result === void 0 ? void 0 : [result[0], result[1] + 1];
    } else if (presenceOctet === 0) {
      return [void 0, 1];
    }
  };
}

// ts-mls/src/util/enumHelpers.ts
function enumNumberToKey(t) {
  return (n) => Object.values(t).includes(n) ? reverseMap(t)[n] : void 0;
}
function reverseMap(obj) {
  return Object.entries(obj).reduce(
    (acc, [key, value]) => ({
      ...acc,
      [value]: key
    }),
    {}
  );
}
function openEnumNumberToKey(rec) {
  return (n) => {
    const decoded = enumNumberToKey(rec)(n);
    if (decoded === void 0) return n.toString();
    else return decoded;
  };
}
function openEnumNumberEncoder(rec) {
  return (s) => {
    const x = rec[s];
    if (x === void 0) return Number(s);
    else return x;
  };
}

// ts-mls/src/crypto/ciphersuite.ts
var ciphersuites = {
  MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519: 1,
  MLS_128_DHKEMP256_AES128GCM_SHA256_P256: 2,
  MLS_128_DHKEMX25519_CHACHA20POLY1305_SHA256_Ed25519: 3,
  MLS_256_DHKEMX448_AES256GCM_SHA512_Ed448: 4,
  MLS_256_DHKEMP521_AES256GCM_SHA512_P521: 5,
  MLS_256_DHKEMX448_CHACHA20POLY1305_SHA512_Ed448: 6,
  MLS_256_DHKEMP384_AES256GCM_SHA384_P384: 7,
  MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65: 33,
  MLS_128_MLKEM512_AES128GCM_SHA256_Ed25519: 77,
  MLS_128_MLKEM512_CHACHA20POLY1305_SHA256_Ed25519: 78,
  MLS_256_MLKEM768_AES256GCM_SHA384_Ed25519: 79,
  MLS_256_MLKEM768_CHACHA20POLY1305_SHA384_Ed25519: 80,
  MLS_256_MLKEM1024_AES256GCM_SHA512_Ed25519: 81,
  MLS_256_MLKEM1024_CHACHA20POLY1305_SHA512_Ed25519: 82,
  MLS_256_XWING_AES256GCM_SHA512_Ed25519: 83,
  MLS_256_XWING_CHACHA20POLY1305_SHA512_Ed25519: 84,
  MLS_256_MLKEM1024_AES256GCM_SHA512_MLDSA87: 85,
  MLS_256_MLKEM1024_CHACHA20POLY1305_SHA512_MLDSA87: 86,
  MLS_256_XWING_AES256GCM_SHA512_MLDSA87: 87,
  MLS_256_XWING_CHACHA20POLY1305_SHA512_MLDSA87: 88
};
var ciphersuiteEncoder = contramapBufferEncoder(
  uint16Encoder,
  openEnumNumberEncoder(ciphersuites)
);
var encodeCiphersuite = encode(ciphersuiteEncoder);
var decodeCiphersuite = mapDecoderOption(
  decodeUint16,
  openEnumNumberToKey(ciphersuites)
);
function getCiphersuiteFromName(name) {
  return ciphersuiteValues[ciphersuites[name]];
}
var ciphersuiteValues = {
  1: {
    hash: "SHA-256",
    hpke: {
      kem: "DHKEM-X25519-HKDF-SHA256",
      aead: "AES128GCM",
      kdf: "HKDF-SHA256"
    },
    signature: "Ed25519",
    name: "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519"
  },
  2: {
    hash: "SHA-256",
    hpke: {
      kem: "DHKEM-P256-HKDF-SHA256",
      aead: "AES128GCM",
      kdf: "HKDF-SHA256"
    },
    signature: "P256",
    name: "MLS_128_DHKEMP256_AES128GCM_SHA256_P256"
  },
  3: {
    hash: "SHA-256",
    hpke: {
      kem: "DHKEM-X25519-HKDF-SHA256",
      aead: "CHACHA20POLY1305",
      kdf: "HKDF-SHA256"
    },
    signature: "Ed25519",
    name: "MLS_128_DHKEMX25519_CHACHA20POLY1305_SHA256_Ed25519"
  },
  4: {
    hash: "SHA-512",
    hpke: {
      kem: "DHKEM-X448-HKDF-SHA512",
      aead: "AES256GCM",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed448",
    name: "MLS_256_DHKEMX448_AES256GCM_SHA512_Ed448"
  },
  5: {
    hash: "SHA-512",
    hpke: {
      kem: "DHKEM-P521-HKDF-SHA512",
      aead: "AES256GCM",
      kdf: "HKDF-SHA512"
    },
    signature: "P521",
    name: "MLS_256_DHKEMP521_AES256GCM_SHA512_P521"
  },
  6: {
    hash: "SHA-512",
    hpke: {
      kem: "DHKEM-X448-HKDF-SHA512",
      aead: "CHACHA20POLY1305",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed448",
    name: "MLS_256_DHKEMX448_CHACHA20POLY1305_SHA512_Ed448"
  },
  7: {
    hash: "SHA-384",
    hpke: {
      kem: "DHKEM-P384-HKDF-SHA384",
      aead: "AES256GCM",
      kdf: "HKDF-SHA384"
    },
    signature: "P384",
    name: "MLS_256_DHKEMP384_AES256GCM_SHA384_P384"
  },
  33: {
    hash: "SHA-384",
    hpke: {
      kem: "ML-KEM-768",
      aead: "AES256GCM",
      kdf: "HKDF-SHA384"
    },
    signature: "ML-DSA-65",
    name: "MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65"
  },
  77: {
    hash: "SHA-256",
    hpke: {
      kem: "ML-KEM-512",
      aead: "AES256GCM",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed25519",
    name: "MLS_128_MLKEM512_AES128GCM_SHA256_Ed25519"
  },
  78: {
    hash: "SHA-256",
    hpke: {
      kem: "ML-KEM-512",
      aead: "CHACHA20POLY1305",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed25519",
    name: "MLS_128_MLKEM512_CHACHA20POLY1305_SHA256_Ed25519"
  },
  79: {
    hash: "SHA-384",
    hpke: {
      kem: "ML-KEM-768",
      aead: "AES256GCM",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed25519",
    name: "MLS_256_MLKEM768_AES256GCM_SHA384_Ed25519"
  },
  80: {
    hash: "SHA-384",
    hpke: {
      kem: "ML-KEM-768",
      aead: "CHACHA20POLY1305",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed25519",
    name: "MLS_256_MLKEM768_CHACHA20POLY1305_SHA384_Ed25519"
  },
  81: {
    hash: "SHA-512",
    hpke: {
      kem: "ML-KEM-1024",
      aead: "AES256GCM",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed25519",
    name: "MLS_256_MLKEM1024_AES256GCM_SHA512_Ed25519"
  },
  82: {
    hash: "SHA-512",
    hpke: {
      kem: "ML-KEM-1024",
      aead: "CHACHA20POLY1305",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed25519",
    name: "MLS_256_MLKEM1024_CHACHA20POLY1305_SHA512_Ed25519"
  },
  83: {
    hash: "SHA-512",
    hpke: {
      kem: "X-Wing",
      aead: "AES256GCM",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed25519",
    name: "MLS_256_XWING_AES256GCM_SHA512_Ed25519"
  },
  84: {
    hash: "SHA-512",
    hpke: {
      kem: "X-Wing",
      aead: "CHACHA20POLY1305",
      kdf: "HKDF-SHA512"
    },
    signature: "Ed25519",
    name: "MLS_256_XWING_CHACHA20POLY1305_SHA512_Ed25519"
  },
  85: {
    hash: "SHA-512",
    hpke: {
      kem: "ML-KEM-1024",
      aead: "AES256GCM",
      kdf: "HKDF-SHA512"
    },
    signature: "ML-DSA-87",
    name: "MLS_256_MLKEM1024_AES256GCM_SHA512_MLDSA87"
  },
  86: {
    hash: "SHA-512",
    hpke: {
      kem: "ML-KEM-1024",
      aead: "CHACHA20POLY1305",
      kdf: "HKDF-SHA512"
    },
    signature: "ML-DSA-87",
    name: "MLS_256_MLKEM1024_CHACHA20POLY1305_SHA512_MLDSA87"
  },
  87: {
    hash: "SHA-512",
    hpke: {
      kem: "X-Wing",
      aead: "AES256GCM",
      kdf: "HKDF-SHA512"
    },
    signature: "ML-DSA-87",
    name: "MLS_256_XWING_AES256GCM_SHA512_MLDSA87"
  },
  88: {
    hash: "SHA-512",
    hpke: {
      kem: "X-Wing",
      aead: "CHACHA20POLY1305",
      kdf: "HKDF-SHA512"
    },
    signature: "ML-DSA-87",
    name: "MLS_256_XWING_CHACHA20POLY1305_SHA512_MLDSA87"
  }
};

// ts-mls/src/defaultExtensionType.ts
var defaultExtensionTypes = {
  application_id: 1,
  ratchet_tree: 2,
  required_capabilities: 3,
  external_pub: 4,
  external_senders: 5
};
var defaultExtensionTypeEncoder = contramapBufferEncoder(
  uint16Encoder,
  (n) => defaultExtensionTypes[n]
);
var encodeDefaultExtensionType = encode(defaultExtensionTypeEncoder);
var decodeDefaultExtensionType = mapDecoderOption(
  decodeUint16,
  enumNumberToKey(defaultExtensionTypes)
);

// ts-mls/src/util/constantTimeCompare.ts
function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a[i] ^ b[i];
  }
  return result === 0;
}

// ts-mls/src/extension.ts
var extensionTypeEncoder = (t) => typeof t === "number" ? uint16Encoder(t) : defaultExtensionTypeEncoder(t);
var encodeExtensionType = encode(extensionTypeEncoder);
var decodeExtensionType = orDecoder(decodeDefaultExtensionType, decodeUint16);
var extensionEncoder = contramapBufferEncoders(
  [extensionTypeEncoder, varLenDataEncoder],
  (e) => [e.extensionType, e.extensionData]
);
var encodeExtension = encode(extensionEncoder);
var decodeExtension = mapDecoders(
  [decodeExtensionType, decodeVarLenData],
  (extensionType, extensionData) => ({ extensionType, extensionData })
);
function extensionEqual(a, b) {
  return a.extensionType === b.extensionType && constantTimeEqual(a.extensionData, b.extensionData);
}
function extensionsEqual(a, b) {
  if (a.length !== b.length) return false;
  return a.every((val, i) => extensionEqual(val, b[i]));
}
function extensionsSupportedByCapabilities(requiredExtensions, capabilities) {
  return requiredExtensions.filter((ex) => !isDefaultExtension(ex.extensionType)).every((ex) => capabilities.extensions.includes(extensionTypeToNumber(ex.extensionType)));
}
function isDefaultExtension(t) {
  return typeof t !== "number";
}
function extensionTypeToNumber(t) {
  return typeof t === "number" ? t : defaultExtensionTypes[t];
}

// ts-mls/src/crypto/signature.ts
var encodeSignContent = encode(composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]));
async function signWithLabel(signKey, label, content, s) {
  const labeled = encodeSignContent([new TextEncoder().encode(`MLS 1.0 ${label}`), content]);
  try {
    return await s.sign(signKey, labeled);
  } finally {
    labeled.fill(0);
  }
}
async function verifyWithLabel(publicKey, label, content, signature, s) {
  const labeled = encodeSignContent([new TextEncoder().encode(`MLS 1.0 ${label}`), content]);
  try {
    return await s.verify(publicKey, labeled, signature);
  } finally {
    labeled.fill(0);
  }
}

// ts-mls/src/protocolVersion.ts
var protocolVersions = {
  mls10: 1
};
var protocolVersionEncoder = contramapBufferEncoder(
  uint16Encoder,
  (t) => protocolVersions[t]
);
var encodeProtocolVersion = encode(protocolVersionEncoder);
var decodeProtocolVersion = mapDecoderOption(
  decodeUint16,
  enumNumberToKey(protocolVersions)
);

// ts-mls/src/credentialType.ts
var credentialTypes = {
  basic: 1,
  x509: 2
};
var credentialTypeEncoder = contramapBufferEncoder(
  uint16Encoder,
  openEnumNumberEncoder(credentialTypes)
);
var encodeCredentialType = encode(credentialTypeEncoder);
var decodeCredentialType = mapDecoderOption(
  decodeUint16,
  openEnumNumberToKey(credentialTypes)
);

// ts-mls/src/capabilities.ts
var capabilitiesEncoder = contramapBufferEncoders(
  [
    varLenTypeEncoder(protocolVersionEncoder),
    varLenTypeEncoder(ciphersuiteEncoder),
    varLenTypeEncoder(uint16Encoder),
    varLenTypeEncoder(uint16Encoder),
    varLenTypeEncoder(credentialTypeEncoder)
  ],
  (cap) => [cap.versions, cap.ciphersuites, cap.extensions, cap.proposals, cap.credentials]
);
var encodeCapabilities = encode(capabilitiesEncoder);
var decodeCapabilities = mapDecoders(
  [
    decodeVarLenType(decodeProtocolVersion),
    decodeVarLenType(decodeCiphersuite),
    decodeVarLenType(decodeUint16),
    decodeVarLenType(decodeUint16),
    decodeVarLenType(decodeCredentialType)
  ],
  (versions, ciphersuites2, extensions, proposals, credentials) => ({
    versions,
    ciphersuites: ciphersuites2,
    extensions,
    proposals,
    credentials
  })
);

// ts-mls/src/credential.ts
var credentialBasicEncoder = contramapBufferEncoders(
  [credentialTypeEncoder, varLenDataEncoder],
  (c) => [c.credentialType, c.identity]
);
var encodeCredentialBasic = encode(credentialBasicEncoder);
var credentialX509Encoder = contramapBufferEncoders(
  [credentialTypeEncoder, varLenTypeEncoder(varLenDataEncoder)],
  (c) => [c.credentialType, c.certificates]
);
var encodeCredentialX509 = encode(credentialX509Encoder);
var credentialCustomEncoder = contramapBufferEncoders(
  [credentialTypeEncoder, varLenDataEncoder],
  (c) => [c.credentialType, c.data]
);
var encodeCredentialCustom = encode(credentialCustomEncoder);
var credentialEncoder = (c) => {
  switch (c.credentialType) {
    case "basic":
      return credentialBasicEncoder(c);
    case "x509":
      return credentialX509Encoder(c);
    default:
      return credentialCustomEncoder(c);
  }
};
var encodeCredential = encode(credentialEncoder);
var decodeCredentialBasic = mapDecoder(decodeVarLenData, (identity) => ({
  credentialType: "basic",
  identity
}));
var decodeCredentialX509 = mapDecoder(
  decodeVarLenType(decodeVarLenData),
  (certificates) => ({ credentialType: "x509", certificates })
);
var decodeCredential = flatMapDecoder(
  decodeCredentialType,
  (credentialType) => {
    switch (credentialType) {
      case "basic":
        return decodeCredentialBasic;
      case "x509":
        return decodeCredentialX509;
    }
  }
);

// ts-mls/src/leafNodeSource.ts
var leafNodeSources = {
  key_package: 1,
  update: 2,
  commit: 3
};
var leafNodeSourceEncoder = contramapBufferEncoder(
  uint8Encoder,
  (t) => leafNodeSources[t]
);
var encodeLeafNodeSource = encode(leafNodeSourceEncoder);
var decodeLeafNodeSource = mapDecoderOption(
  decodeUint8,
  enumNumberToKey(leafNodeSources)
);

// ts-mls/src/lifetime.ts
var lifetimeEncoder = contramapBufferEncoders(
  [uint64Encoder, uint64Encoder],
  (lt) => [lt.notBefore, lt.notAfter]
);
var encodeLifetime = encode(lifetimeEncoder);
var decodeLifetime = mapDecoders([decodeUint64, decodeUint64], (notBefore, notAfter) => ({
  notBefore,
  notAfter
}));

// ts-mls/src/leafNode.ts
var leafNodeDataEncoder = contramapBufferEncoders(
  [varLenDataEncoder, varLenDataEncoder, credentialEncoder, capabilitiesEncoder],
  (data) => [data.hpkePublicKey, data.signaturePublicKey, data.credential, data.capabilities]
);
var encodeLeafNodeData = encode(leafNodeDataEncoder);
var decodeLeafNodeData = mapDecoders(
  [decodeVarLenData, decodeVarLenData, decodeCredential, decodeCapabilities],
  (hpkePublicKey, signaturePublicKey, credential, capabilities) => ({
    hpkePublicKey,
    signaturePublicKey,
    credential,
    capabilities
  })
);
var leafNodeInfoKeyPackageEncoder = contramapBufferEncoders(
  [leafNodeSourceEncoder, lifetimeEncoder, varLenTypeEncoder(extensionEncoder)],
  (info) => ["key_package", info.lifetime, info.extensions]
);
var encodeLeafNodeInfoKeyPackage = encode(leafNodeInfoKeyPackageEncoder);
var leafNodeInfoUpdateOmittedEncoder = contramapBufferEncoders(
  [leafNodeSourceEncoder, varLenTypeEncoder(extensionEncoder)],
  (i) => [i.leafNodeSource, i.extensions]
);
var encodeLeafNodeInfoUpdateOmitted = encode(leafNodeInfoUpdateOmittedEncoder);
var leafNodeInfoCommitOmittedEncoder = contramapBufferEncoders(
  [leafNodeSourceEncoder, varLenDataEncoder, varLenTypeEncoder(extensionEncoder)],
  (info) => [info.leafNodeSource, info.parentHash, info.extensions]
);
var encodeLeafNodeInfoCommitOmitted = encode(
  leafNodeInfoCommitOmittedEncoder
);
var leafNodeInfoOmittedEncoder = (info) => {
  switch (info.leafNodeSource) {
    case "key_package":
      return leafNodeInfoKeyPackageEncoder(info);
    case "update":
      return leafNodeInfoUpdateOmittedEncoder(info);
    case "commit":
      return leafNodeInfoCommitOmittedEncoder(info);
  }
};
var encodeLeafNodeInfoOmitted = encode(leafNodeInfoOmittedEncoder);
var decodeLeafNodeInfoKeyPackage = mapDecoders(
  [decodeLifetime, decodeVarLenType(decodeExtension)],
  (lifetime, extensions) => ({
    leafNodeSource: "key_package",
    lifetime,
    extensions
  })
);
var decodeLeafNodeInfoUpdateOmitted = mapDecoder(
  decodeVarLenType(decodeExtension),
  (extensions) => ({
    leafNodeSource: "update",
    extensions
  })
);
var decodeLeafNodeInfoCommitOmitted = mapDecoders(
  [decodeVarLenData, decodeVarLenType(decodeExtension)],
  (parentHash, extensions) => ({
    leafNodeSource: "commit",
    parentHash,
    extensions
  })
);
var decodeLeafNodeInfoOmitted = flatMapDecoder(
  decodeLeafNodeSource,
  (leafNodeSource) => {
    switch (leafNodeSource) {
      case "key_package":
        return decodeLeafNodeInfoKeyPackage;
      case "update":
        return decodeLeafNodeInfoUpdateOmitted;
      case "commit":
        return decodeLeafNodeInfoCommitOmitted;
    }
  }
);
var leafNodeInfoUpdateEncoder = contramapBufferEncoders(
  [leafNodeInfoUpdateOmittedEncoder, varLenDataEncoder, uint32Encoder],
  (i) => [i, i.groupId, i.leafIndex]
);
var encodeLeafNodeInfoUpdate = encode(leafNodeInfoUpdateEncoder);
var leafNodeInfoCommitEncoder = contramapBufferEncoders(
  [leafNodeInfoCommitOmittedEncoder, varLenDataEncoder, uint32Encoder],
  (info) => [info, info.groupId, info.leafIndex]
);
var encodeLeafNodeInfoCommit = encode(leafNodeInfoCommitEncoder);
var leafNodeInfoEncoder = (info) => {
  switch (info.leafNodeSource) {
    case "key_package":
      return leafNodeInfoKeyPackageEncoder(info);
    case "update":
      return leafNodeInfoUpdateEncoder(info);
    case "commit":
      return leafNodeInfoCommitEncoder(info);
  }
};
var encodeLeafNodeInfo = encode(leafNodeInfoEncoder);
var decodeLeafNodeInfoUpdate = mapDecoders(
  [decodeLeafNodeInfoUpdateOmitted, decodeVarLenData, decodeUint32],
  (ln, groupId, leafIndex) => ({
    ...ln,
    groupId,
    leafIndex
  })
);
var decodeLeafNodeInfoCommit = mapDecoders(
  [decodeLeafNodeInfoCommitOmitted, decodeVarLenData, decodeUint32],
  (ln, groupId, leafIndex) => ({
    ...ln,
    groupId,
    leafIndex
  })
);
var decodeLeafNodeInfo = flatMapDecoder(
  decodeLeafNodeSource,
  (leafNodeSource) => {
    switch (leafNodeSource) {
      case "key_package":
        return decodeLeafNodeInfoKeyPackage;
      case "update":
        return decodeLeafNodeInfoUpdate;
      case "commit":
        return decodeLeafNodeInfoCommit;
    }
  }
);
var leafNodeTBSEncoder = contramapBufferEncoders(
  [leafNodeDataEncoder, leafNodeInfoEncoder],
  (tbs) => [tbs, tbs]
);
var encodeLeafNodeTBS = encode(leafNodeTBSEncoder);
var leafNodeEncoder = contramapBufferEncoders(
  [leafNodeDataEncoder, leafNodeInfoOmittedEncoder, varLenDataEncoder],
  (leafNode) => [leafNode, leafNode, leafNode.signature]
);
var encodeLeafNode = encode(leafNodeEncoder);
var decodeLeafNode = mapDecoders(
  [decodeLeafNodeData, decodeLeafNodeInfoOmitted, decodeVarLenData],
  (data, info, signature) => ({
    ...data,
    ...info,
    signature
  })
);
var decodeLeafNodeKeyPackage = mapDecoderOption(
  decodeLeafNode,
  (ln) => ln.leafNodeSource === "key_package" ? ln : void 0
);
var decodeLeafNodeCommit = mapDecoderOption(
  decodeLeafNode,
  (ln) => ln.leafNodeSource === "commit" ? ln : void 0
);
var decodeLeafNodeUpdate = mapDecoderOption(
  decodeLeafNode,
  (ln) => ln.leafNodeSource === "update" ? ln : void 0
);
function toTbs(leafNode, groupId, leafIndex) {
  switch (leafNode.leafNodeSource) {
    case "key_package":
      return { ...leafNode, leafNodeSource: leafNode.leafNodeSource };
    case "update":
      return { ...leafNode, leafNodeSource: leafNode.leafNodeSource, groupId, leafIndex };
    case "commit":
      return { ...leafNode, leafNodeSource: leafNode.leafNodeSource, groupId, leafIndex };
  }
}
async function signLeafNodeCommit(tbs, signaturePrivateKey, sig) {
  return {
    ...tbs,
    signature: await signWithLabel(signaturePrivateKey, "LeafNodeTBS", encode(leafNodeTBSEncoder)(tbs), sig)
  };
}
async function signLeafNodeKeyPackage(tbs, signaturePrivateKey, sig) {
  return {
    ...tbs,
    signature: await signWithLabel(signaturePrivateKey, "LeafNodeTBS", encode(leafNodeTBSEncoder)(tbs), sig)
  };
}
function verifyLeafNodeSignature(leaf, groupId, leafIndex, sig) {
  return verifyWithLabel(
    leaf.signaturePublicKey,
    "LeafNodeTBS",
    encode(leafNodeTBSEncoder)(toTbs(leaf, groupId, leafIndex)),
    leaf.signature,
    sig
  );
}
function verifyLeafNodeSignatureKeyPackage(leaf, sig) {
  return verifyWithLabel(leaf.signaturePublicKey, "LeafNodeTBS", encode(leafNodeTBSEncoder)(leaf), leaf.signature, sig);
}

// ts-mls/src/keyPackage.ts
var keyPackageTBSEncoder = contramapBufferEncoders(
  [protocolVersionEncoder, ciphersuiteEncoder, varLenDataEncoder, leafNodeEncoder, varLenTypeEncoder(extensionEncoder)],
  (keyPackageTBS) => [
    keyPackageTBS.version,
    keyPackageTBS.cipherSuite,
    keyPackageTBS.initKey,
    keyPackageTBS.leafNode,
    keyPackageTBS.extensions
  ]
);
var encodeKeyPackageTBS = encode(keyPackageTBSEncoder);
var decodeKeyPackageTBS = mapDecoders(
  [
    decodeProtocolVersion,
    decodeCiphersuite,
    decodeVarLenData,
    decodeLeafNodeKeyPackage,
    decodeVarLenType(decodeExtension)
  ],
  (version, cipherSuite, initKey, leafNode, extensions) => ({
    version,
    cipherSuite,
    initKey,
    leafNode,
    extensions
  })
);
var keyPackageEncoder = contramapBufferEncoders(
  [keyPackageTBSEncoder, varLenDataEncoder],
  (keyPackage) => [keyPackage, keyPackage.signature]
);
var encodeKeyPackage = encode(keyPackageEncoder);
var decodeKeyPackage = mapDecoders(
  [decodeKeyPackageTBS, decodeVarLenData],
  (keyPackageTBS, signature) => ({
    ...keyPackageTBS,
    signature
  })
);
async function signKeyPackage(tbs, signKey, s) {
  return { ...tbs, signature: await signWithLabel(signKey, "KeyPackageTBS", encode(keyPackageTBSEncoder)(tbs), s) };
}
async function verifyKeyPackage(kp, s) {
  return verifyWithLabel(
    kp.leafNode.signaturePublicKey,
    "KeyPackageTBS",
    encode(keyPackageTBSEncoder)(kp),
    kp.signature,
    s
  );
}
function makeKeyPackageRef(value, h) {
  return refhash("MLS 1.0 KeyPackage Reference", encode(keyPackageEncoder)(value), h);
}
async function generateKeyPackageWithKey(credential, capabilities, lifetime, extensions, signatureKeyPair, cs, leafNodeExtensions) {
  const initKeys = await cs.hpke.generateKeyPair();
  let hpkePrivateKey;
  let initBytes;
  let hpkeBytes;
  try {
    const hpkeKeys = await cs.hpke.generateKeyPair();
    hpkePrivateKey = hpkeKeys.privateKey;
    initBytes = await cs.hpke.exportPrivateKey(initKeys.privateKey);
    hpkeBytes = await cs.hpke.exportPrivateKey(hpkePrivateKey);
    const leafNodeTbs = {
      leafNodeSource: "key_package",
      hpkePublicKey: await cs.hpke.exportPublicKey(hpkeKeys.publicKey),
      signaturePublicKey: signatureKeyPair.publicKey,
      extensions: leafNodeExtensions ?? [],
      credential,
      capabilities,
      lifetime
    };
    const tbs = {
      version: "mls10",
      cipherSuite: cs.name,
      initKey: await cs.hpke.exportPublicKey(initKeys.publicKey),
      leafNode: await signLeafNodeKeyPackage(leafNodeTbs, signatureKeyPair.signKey, cs.signature),
      extensions
    };
    const publicPackage = await signKeyPackage(tbs, signatureKeyPair.signKey, cs.signature);
    return {
      publicPackage,
      privatePackage: {
        initPrivateKey: initBytes,
        hpkePrivateKey: hpkeBytes,
        signaturePrivateKey: signatureKeyPair.signKey
      }
    };
  } catch (error) {
    initBytes?.fill(0);
    hpkeBytes?.fill(0);
    throw error;
  } finally {
    cs.hpke.destroyPrivateKey?.(initKeys.privateKey);
    if (hpkePrivateKey !== void 0) cs.hpke.destroyPrivateKey?.(hpkePrivateKey);
  }
}
async function generateKeyPackage(credential, capabilities, lifetime, extensions, cs, leafNodeExtensions) {
  const sigKeys = await cs.signature.keygen();
  try {
    return await generateKeyPackageWithKey(credential, capabilities, lifetime, extensions, sigKeys, cs, leafNodeExtensions);
  } catch (error) {
    sigKeys.signKey.fill(0);
    throw error;
  }
}

// ts-mls/src/crypto/kdf.ts
function expandWithLabel(secret, label, context, length, kdf) {
  return kdf.expand(
    secret,
    encode(composeBufferEncoders([uint16Encoder, varLenDataEncoder, varLenDataEncoder]))([
      length,
      new TextEncoder().encode(`MLS 1.0 ${label}`),
      context
    ]),
    length
  );
}
async function deriveSecret(secret, label, kdf) {
  return expandWithLabel(secret, label, new Uint8Array(), kdf.size, kdf);
}
async function deriveTreeSecret(secret, label, generation, length, kdf) {
  return expandWithLabel(secret, label, encode(uint32Encoder)(generation), length, kdf);
}

// ts-mls/src/presharedkey.ts
var pskTypes = {
  external: 1,
  resumption: 2
};
var pskTypeEncoder = contramapBufferEncoder(uint8Encoder, (t) => pskTypes[t]);
var encodePskType = encode(pskTypeEncoder);
var decodePskType = mapDecoderOption(decodeUint8, enumNumberToKey(pskTypes));
var resumptionPSKUsages = {
  application: 1,
  reinit: 2,
  branch: 3
};
var resumptionPSKUsageEncoder = contramapBufferEncoder(
  uint8Encoder,
  (u) => resumptionPSKUsages[u]
);
var encodeResumptionPSKUsage = encode(resumptionPSKUsageEncoder);
var decodeResumptionPSKUsage = mapDecoderOption(
  decodeUint8,
  enumNumberToKey(resumptionPSKUsages)
);
var encodePskInfoExternal = contramapBufferEncoders(
  [pskTypeEncoder, varLenDataEncoder],
  (i) => [i.psktype, i.pskId]
);
var encodePskInfoResumption = contramapBufferEncoders(
  [pskTypeEncoder, resumptionPSKUsageEncoder, varLenDataEncoder, uint64Encoder],
  (info) => [info.psktype, info.usage, info.pskGroupId, info.pskEpoch]
);
var decodePskInfoResumption = mapDecoders(
  [decodeResumptionPSKUsage, decodeVarLenData, decodeUint64],
  (usage, pskGroupId, pskEpoch) => {
    return { usage, pskGroupId, pskEpoch };
  }
);
var pskInfoEncoder = (info) => {
  switch (info.psktype) {
    case "external":
      return encodePskInfoExternal(info);
    case "resumption":
      return encodePskInfoResumption(info);
  }
};
var encodePskInfo = encode(pskInfoEncoder);
var decodePskInfo = flatMapDecoder(decodePskType, (psktype) => {
  switch (psktype) {
    case "external":
      return mapDecoder(decodeVarLenData, (pskId) => ({
        psktype,
        pskId
      }));
    case "resumption":
      return mapDecoder(decodePskInfoResumption, (resumption) => ({
        psktype,
        ...resumption
      }));
  }
});
var pskIdEncoder = contramapBufferEncoders(
  [pskInfoEncoder, varLenDataEncoder],
  (pskid) => [pskid, pskid.pskNonce]
);
var encodePskId = encode(pskIdEncoder);
var decodePskId = mapDecoders(
  [decodePskInfo, decodeVarLenData],
  (info, pskNonce) => ({ ...info, pskNonce })
);
var pskLabelEncoder = contramapBufferEncoders(
  [pskIdEncoder, uint16Encoder, uint16Encoder],
  (label) => [label.id, label.index, label.count]
);
var encodePskLabel = encode(pskLabelEncoder);
var decodePskLabel = mapDecoders(
  [decodePskId, decodeUint16, decodeUint16],
  (id2, index, count) => ({ id: id2, index, count })
);
async function updatePskSecret(secret, pskId, psk, index, count, impl) {
  const zeroes = new Uint8Array(impl.kdf.size);
  return impl.kdf.extract(
    await expandWithLabel(
      await impl.kdf.extract(zeroes, psk),
      "derived psk",
      encode(pskLabelEncoder)({ id: pskId, index, count }),
      impl.kdf.size,
      impl.kdf
    ),
    secret
  );
}

// ts-mls/src/defaultProposalType.ts
var defaultProposalTypes = {
  add: 1,
  update: 2,
  remove: 3,
  psk: 4,
  reinit: 5,
  external_init: 6,
  group_context_extensions: 7
};
var defaultProposalTypeEncoder = contramapBufferEncoder(
  uint16Encoder,
  (n) => defaultProposalTypes[n]
);
var encodeDefaultProposalType = encode(defaultProposalTypeEncoder);
var decodeDefaultProposalType = mapDecoderOption(
  decodeUint16,
  enumNumberToKey(defaultProposalTypes)
);

// ts-mls/src/proposal.ts
var addEncoder = contramapBufferEncoder(keyPackageEncoder, (a) => a.keyPackage);
var encodeAdd = encode(addEncoder);
var decodeAdd = mapDecoder(decodeKeyPackage, (keyPackage) => ({ keyPackage }));
var updateEncoder = contramapBufferEncoder(leafNodeEncoder, (u) => u.leafNode);
var encodeUpdate = encode(updateEncoder);
var decodeUpdate = mapDecoder(decodeLeafNodeUpdate, (leafNode) => ({ leafNode }));
var removeEncoder = contramapBufferEncoder(uint32Encoder, (r) => r.removed);
var encodeRemove = encode(removeEncoder);
var decodeRemove = mapDecoder(decodeUint32, (removed) => ({ removed }));
var pskEncoder = contramapBufferEncoder(pskIdEncoder, (p) => p.preSharedKeyId);
var encodePSK = encode(pskEncoder);
var decodePSK = mapDecoder(decodePskId, (preSharedKeyId) => ({ preSharedKeyId }));
var reinitEncoder = contramapBufferEncoders(
  [varLenDataEncoder, protocolVersionEncoder, ciphersuiteEncoder, varLenTypeEncoder(extensionEncoder)],
  (r) => [r.groupId, r.version, r.cipherSuite, r.extensions]
);
var encodeReinit = encode(reinitEncoder);
var decodeReinit = mapDecoders(
  [decodeVarLenData, decodeProtocolVersion, decodeCiphersuite, decodeVarLenType(decodeExtension)],
  (groupId, version, cipherSuite, extensions) => ({ groupId, version, cipherSuite, extensions })
);
var externalInitEncoder = contramapBufferEncoder(
  varLenDataEncoder,
  (e) => e.kemOutput
);
var encodeExternalInit = encode(externalInitEncoder);
var decodeExternalInit = mapDecoder(decodeVarLenData, (kemOutput) => ({ kemOutput }));
var groupContextExtensionsEncoder = contramapBufferEncoder(
  varLenTypeEncoder(extensionEncoder),
  (g) => g.extensions
);
var encodeGroupContextExtensions = encode(groupContextExtensionsEncoder);
var decodeGroupContextExtensions = mapDecoder(
  decodeVarLenType(decodeExtension),
  (extensions) => ({ extensions })
);
var proposalAddEncoder = contramapBufferEncoders(
  [defaultProposalTypeEncoder, addEncoder],
  (p) => [p.proposalType, p.add]
);
var encodeProposalAdd = encode(proposalAddEncoder);
var proposalUpdateEncoder = contramapBufferEncoders(
  [defaultProposalTypeEncoder, updateEncoder],
  (p) => [p.proposalType, p.update]
);
var encodeProposalUpdate = encode(proposalUpdateEncoder);
var proposalRemoveEncoder = contramapBufferEncoders(
  [defaultProposalTypeEncoder, removeEncoder],
  (p) => [p.proposalType, p.remove]
);
var encodeProposalRemove = encode(proposalRemoveEncoder);
var proposalPSKEncoder = contramapBufferEncoders(
  [defaultProposalTypeEncoder, pskEncoder],
  (p) => [p.proposalType, p.psk]
);
var encodeProposalPSK = encode(proposalPSKEncoder);
var proposalReinitEncoder = contramapBufferEncoders(
  [defaultProposalTypeEncoder, reinitEncoder],
  (p) => [p.proposalType, p.reinit]
);
var encodeProposalReinit = encode(proposalReinitEncoder);
var proposalExternalInitEncoder = contramapBufferEncoders(
  [defaultProposalTypeEncoder, externalInitEncoder],
  (p) => [p.proposalType, p.externalInit]
);
var encodeProposalExternalInit = encode(proposalExternalInitEncoder);
var proposalGroupContextExtensionsEncoder = contramapBufferEncoders(
  [defaultProposalTypeEncoder, groupContextExtensionsEncoder],
  (p) => [p.proposalType, p.groupContextExtensions]
);
var encodeProposalGroupContextExtensions = encode(
  proposalGroupContextExtensionsEncoder
);
var proposalCustomEncoder = contramapBufferEncoders(
  [uint16Encoder, varLenDataEncoder],
  (p) => [p.proposalType, p.proposalData]
);
var encodeProposalCustom = encode(proposalCustomEncoder);
var proposalEncoder = (p) => {
  switch (p.proposalType) {
    case "add":
      return proposalAddEncoder(p);
    case "update":
      return proposalUpdateEncoder(p);
    case "remove":
      return proposalRemoveEncoder(p);
    case "psk":
      return proposalPSKEncoder(p);
    case "reinit":
      return proposalReinitEncoder(p);
    case "external_init":
      return proposalExternalInitEncoder(p);
    case "group_context_extensions":
      return proposalGroupContextExtensionsEncoder(p);
    default:
      return proposalCustomEncoder(p);
  }
};
var encodeProposal = encode(proposalEncoder);
var decodeProposalAdd = mapDecoder(decodeAdd, (add3) => ({ proposalType: "add", add: add3 }));
var decodeProposalUpdate = mapDecoder(decodeUpdate, (update) => ({
  proposalType: "update",
  update
}));
var decodeProposalRemove = mapDecoder(decodeRemove, (remove) => ({
  proposalType: "remove",
  remove
}));
var decodeProposalPSK = mapDecoder(decodePSK, (psk) => ({ proposalType: "psk", psk }));
var decodeProposalReinit = mapDecoder(decodeReinit, (reinit) => ({
  proposalType: "reinit",
  reinit
}));
var decodeProposalExternalInit = mapDecoder(
  decodeExternalInit,
  (externalInit) => ({ proposalType: "external_init", externalInit })
);
var decodeProposalGroupContextExtensions = mapDecoder(
  decodeGroupContextExtensions,
  (groupContextExtensions) => ({ proposalType: "group_context_extensions", groupContextExtensions })
);
function decodeProposalCustom(proposalType) {
  return mapDecoder(decodeVarLenData, (proposalData) => ({ proposalType, proposalData }));
}
var decodeProposal = orDecoder(
  flatMapDecoder(decodeDefaultProposalType, (proposalType) => {
    switch (proposalType) {
      case "add":
        return decodeProposalAdd;
      case "update":
        return decodeProposalUpdate;
      case "remove":
        return decodeProposalRemove;
      case "psk":
        return decodeProposalPSK;
      case "reinit":
        return decodeProposalReinit;
      case "external_init":
        return decodeProposalExternalInit;
      case "group_context_extensions":
        return decodeProposalGroupContextExtensions;
    }
  }),
  flatMapDecoder(decodeUint16, (n) => decodeProposalCustom(n))
);

// ts-mls/src/proposalOrRefType.ts
var proposalOrRefTypes = {
  proposal: 1,
  reference: 2
};
var proposalOrRefTypeEncoder = contramapBufferEncoder(
  uint8Encoder,
  (t) => proposalOrRefTypes[t]
);
var encodeProposalOrRefType = encode(proposalOrRefTypeEncoder);
var decodeProposalOrRefType = mapDecoderOption(
  decodeUint8,
  enumNumberToKey(proposalOrRefTypes)
);
var proposalOrRefProposalEncoder = contramapBufferEncoders(
  [proposalOrRefTypeEncoder, proposalEncoder],
  (p) => [p.proposalOrRefType, p.proposal]
);
var encodeProposalOrRefProposal = encode(proposalOrRefProposalEncoder);
var proposalOrRefProposalRefEncoder = contramapBufferEncoders(
  [proposalOrRefTypeEncoder, varLenDataEncoder],
  (r) => [r.proposalOrRefType, r.reference]
);
var encodeProposalOrRefProposalRef = encode(proposalOrRefProposalRefEncoder);
var proposalOrRefEncoder = (input) => {
  switch (input.proposalOrRefType) {
    case "proposal":
      return proposalOrRefProposalEncoder(input);
    case "reference":
      return proposalOrRefProposalRefEncoder(input);
  }
};
var encodeProposalOrRef = encode(proposalOrRefEncoder);
var decodeProposalOrRef = flatMapDecoder(
  decodeProposalOrRefType,
  (proposalOrRefType) => {
    switch (proposalOrRefType) {
      case "proposal":
        return mapDecoder(decodeProposal, (proposal) => ({ proposalOrRefType, proposal }));
      case "reference":
        return mapDecoder(decodeVarLenData, (reference) => ({ proposalOrRefType, reference }));
    }
  }
);

// ts-mls/src/crypto/hpke.ts
function encryptWithLabel(publicKey, label, context, plaintext, hpke) {
  return hpke.seal(
    publicKey,
    plaintext,
    encode(composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]))([
      new TextEncoder().encode(`MLS 1.0 ${label}`),
      context
    ]),
    new Uint8Array()
  );
}
function decryptWithLabel(privateKey, label, context, kemOutput, ciphertext, hpke) {
  return hpke.open(
    privateKey,
    kemOutput,
    ciphertext,
    encode(composeBufferEncoders([varLenDataEncoder, varLenDataEncoder]))([
      new TextEncoder().encode(`MLS 1.0 ${label}`),
      context
    ])
  );
}

// ts-mls/src/groupContext.ts
var groupContextEncoder = contramapBufferEncoders(
  [
    protocolVersionEncoder,
    ciphersuiteEncoder,
    varLenDataEncoder,
    // groupId
    uint64Encoder,
    // epoch
    varLenDataEncoder,
    // treeHash
    varLenDataEncoder,
    // confirmedTranscriptHash
    varLenTypeEncoder(extensionEncoder)
  ],
  (gc) => [gc.version, gc.cipherSuite, gc.groupId, gc.epoch, gc.treeHash, gc.confirmedTranscriptHash, gc.extensions]
);
var encodeGroupContext = encode(groupContextEncoder);
var decodeGroupContext = mapDecoders(
  [
    decodeProtocolVersion,
    decodeCiphersuite,
    decodeVarLenData,
    // groupId
    decodeUint64,
    // epoch
    decodeVarLenData,
    // treeHash
    decodeVarLenData,
    // confirmedTranscriptHash
    decodeVarLenType(decodeExtension)
  ],
  (version, cipherSuite, groupId, epoch, treeHash2, confirmedTranscriptHash, extensions) => ({
    version,
    cipherSuite,
    groupId,
    epoch,
    treeHash: treeHash2,
    confirmedTranscriptHash,
    extensions
  })
);
async function extractEpochSecret(context, joinerSecret, kdf, pskSecret) {
  const psk = pskSecret === void 0 ? new Uint8Array(kdf.size) : pskSecret;
  const extracted = await kdf.extract(joinerSecret, psk);
  try {
    return await expandWithLabel(extracted, "epoch", encode(groupContextEncoder)(context), kdf.size, kdf);
  } finally {
    zeroOutUint8Array(extracted);
  }
}
async function extractJoinerSecret(context, previousInitSecret, commitSecret, kdf) {
  const extracted = await kdf.extract(previousInitSecret, commitSecret);
  try {
    return await expandWithLabel(extracted, "joiner", encode(groupContextEncoder)(context), kdf.size, kdf);
  } finally {
    zeroOutUint8Array(extracted);
  }
}

// ts-mls/src/nodeType.ts
var nodeTypes = {
  leaf: 1,
  parent: 2
};
var nodeTypeEncoder = contramapBufferEncoder(uint8Encoder, (t) => nodeTypes[t]);
var encodeNodeType = encode(nodeTypeEncoder);
var decodeNodeType = mapDecoderOption(decodeUint8, enumNumberToKey(nodeTypes));

// ts-mls/src/parentNode.ts
var parentNodeEncoder = contramapBufferEncoders(
  [varLenDataEncoder, varLenDataEncoder, varLenTypeEncoder(uint32Encoder)],
  (node) => [node.hpkePublicKey, node.parentHash, node.unmergedLeaves]
);
var encodeParentNode = encode(parentNodeEncoder);
var decodeParentNode = mapDecoders(
  [decodeVarLenData, decodeVarLenData, decodeVarLenType(decodeUint32)],
  (hpkePublicKey, parentHash, unmergedLeaves) => ({
    hpkePublicKey,
    parentHash,
    unmergedLeaves
  })
);

// ts-mls/src/treemath.ts
function toNodeIndex(n) {
  return n;
}
function toLeafIndex(n) {
  return n;
}
function log2(x) {
  if (x === 0) return 0;
  let k = 0;
  while (x >> k > 0) {
    k++;
  }
  return k - 1;
}
function level(nodeIndex) {
  if ((nodeIndex & 1) === 0) return 0;
  let k = 0;
  while ((nodeIndex >> k & 1) === 1) {
    k++;
  }
  return k;
}
function isLeaf(nodeIndex) {
  return nodeIndex % 2 == 0;
}
function leafToNodeIndex(leafIndex) {
  return toNodeIndex(leafIndex * 2);
}
function nodeToLeafIndex(nodeIndex) {
  return toLeafIndex(nodeIndex / 2);
}
function leafWidth(nodeWidth2) {
  return nodeWidth2 == 0 ? 0 : (nodeWidth2 - 1) / 2 + 1;
}
function nodeWidth(leafWidth2) {
  return leafWidth2 === 0 ? 0 : 2 * (leafWidth2 - 1) + 1;
}
function rootFromNodeWidth(nodeWidth2) {
  return toNodeIndex((1 << log2(nodeWidth2)) - 1);
}
function root(leafWidth2) {
  const w = nodeWidth(leafWidth2);
  return rootFromNodeWidth(w);
}
function left(nodeIndex) {
  const k = level(nodeIndex);
  if (k === 0) throw new InternalError("leaf node has no children");
  return toNodeIndex(nodeIndex ^ 1 << k - 1);
}
function right(nodeIndex) {
  const k = level(nodeIndex);
  if (k === 0) throw new InternalError("leaf node has no children");
  return toNodeIndex(nodeIndex ^ 3 << k - 1);
}
function parent(nodeIndex, leafWidth2) {
  if (nodeIndex === root(leafWidth2)) throw new InternalError("root node has no parent");
  const k = level(nodeIndex);
  const b = nodeIndex >> k + 1 & 1;
  return toNodeIndex((nodeIndex | 1 << k) ^ b << k + 1);
}
function sibling(x, leafWidth2) {
  const p = parent(x, leafWidth2);
  return x < p ? right(p) : left(p);
}
function directPath(nodeIndex, leafWidth2) {
  const r = root(leafWidth2);
  if (nodeIndex === r) return [];
  const d = [];
  while (nodeIndex !== r) {
    nodeIndex = parent(nodeIndex, leafWidth2);
    d.push(nodeIndex);
  }
  return d;
}
function copath(nodeIndex, leafWidth2) {
  if (nodeIndex === root(leafWidth2)) return [];
  const d = directPath(nodeIndex, leafWidth2);
  d.unshift(nodeIndex);
  d.pop();
  return d.map((y) => sibling(y, leafWidth2));
}
function isAncestor(childNodeIndex, ancestor, nodeWidth2) {
  return directPath(childNodeIndex, leafWidth(nodeWidth2)).includes(ancestor);
}

// ts-mls/src/ratchetTree.ts
var nodeEncoder = (node) => {
  switch (node.nodeType) {
    case "parent":
      return contramapBufferEncoders(
        [nodeTypeEncoder, parentNodeEncoder],
        (n) => [n.nodeType, n.parent]
      )(node);
    case "leaf":
      return contramapBufferEncoders(
        [nodeTypeEncoder, leafNodeEncoder],
        (n) => [n.nodeType, n.leaf]
      )(node);
  }
};
var encodeNode = encode(nodeEncoder);
var decodeNode = flatMapDecoder(decodeNodeType, (nodeType) => {
  switch (nodeType) {
    case "parent":
      return mapDecoder(decodeParentNode, (parent2) => ({
        nodeType,
        parent: parent2
      }));
    case "leaf":
      return mapDecoder(decodeLeafNode, (leaf) => ({
        nodeType,
        leaf
      }));
  }
});
function getHpkePublicKey(n) {
  switch (n.nodeType) {
    case "parent":
      return n.parent.hpkePublicKey;
    case "leaf":
      return n.leaf.hpkePublicKey;
  }
}
function extendRatchetTree(tree) {
  const lastIndex = tree.length - 1;
  if (tree[lastIndex] === void 0) {
    throw new InternalError("The last node in the ratchet tree must be non-blank.");
  }
  const neededSize = nextFullBinaryTreeSize(tree.length);
  const copy = tree.slice();
  while (copy.length < neededSize) {
    copy.push(void 0);
  }
  return copy;
}
function nextFullBinaryTreeSize(n) {
  let d = 0;
  while ((1 << d + 1) - 1 < n) {
    d++;
  }
  return (1 << d + 1) - 1;
}
function stripBlankNodes(tree) {
  let lastNonBlank = tree.length - 1;
  while (lastNonBlank >= 0 && tree[lastNonBlank] === void 0) {
    lastNonBlank--;
  }
  return tree.slice(0, lastNonBlank + 1);
}
var ratchetTreeEncoder = contramapBufferEncoder(
  varLenTypeEncoder(optionalEncoder(nodeEncoder)),
  stripBlankNodes
);
var encodeRatchetTree = encode(ratchetTreeEncoder);
var decodeRatchetTree = mapDecoder(
  decodeVarLenType(decodeOptional(decodeNode)),
  extendRatchetTree
);
function findBlankLeafNodeIndex(tree) {
  const nodeIndex = tree.findIndex((node, nodeIndex2) => node === void 0 && isLeaf(toNodeIndex(nodeIndex2)));
  if (nodeIndex < 0) return void 0;
  else return toNodeIndex(nodeIndex);
}
function findBlankLeafNodeIndexOrExtend(tree) {
  const blankLeaf = findBlankLeafNodeIndex(tree);
  return blankLeaf === void 0 ? toNodeIndex(tree.length + 1) : blankLeaf;
}
function extendTree(tree, leafNode) {
  const newRoot = void 0;
  const insertedNodeIndex = toNodeIndex(tree.length + 1);
  const newTree = [
    ...tree,
    newRoot,
    { nodeType: "leaf", leaf: leafNode },
    ...new Array(tree.length - 1)
  ];
  return [newTree, insertedNodeIndex];
}
function addLeafNode(tree, leafNode) {
  const blankLeaf = findBlankLeafNodeIndex(tree);
  if (blankLeaf === void 0) {
    return extendTree(tree, leafNode);
  }
  const insertedLeafIndex = nodeToLeafIndex(blankLeaf);
  const dp = directPath(blankLeaf, leafWidth(tree.length));
  const copy = tree.slice();
  for (const nodeIndex of dp) {
    const node = tree[nodeIndex];
    if (node !== void 0) {
      const parentNode = node;
      const updated = {
        nodeType: "parent",
        parent: { ...parentNode.parent, unmergedLeaves: [...parentNode.parent.unmergedLeaves, insertedLeafIndex] }
      };
      copy[nodeIndex] = updated;
    }
  }
  copy[blankLeaf] = { nodeType: "leaf", leaf: leafNode };
  return [copy, blankLeaf];
}
function updateLeafNode(tree, leafNode, leafIndex) {
  const leafNodeIndex = leafToNodeIndex(leafIndex);
  const pathToBlank = directPath(leafNodeIndex, leafWidth(tree.length));
  const copy = tree.slice();
  for (const nodeIndex of pathToBlank) {
    const node = tree[nodeIndex];
    if (node !== void 0) {
      copy[nodeIndex] = void 0;
    }
  }
  copy[leafNodeIndex] = { nodeType: "leaf", leaf: leafNode };
  return copy;
}
function removeLeafNode(tree, removedLeafIndex) {
  const leafNodeIndex = leafToNodeIndex(removedLeafIndex);
  const pathToBlank = directPath(leafNodeIndex, leafWidth(tree.length));
  const copy = tree.slice();
  for (const nodeIndex of pathToBlank) {
    const node = tree[nodeIndex];
    if (node !== void 0) {
      copy[nodeIndex] = void 0;
    }
  }
  copy[leafNodeIndex] = void 0;
  return condenseRatchetTreeAfterRemove(copy);
}
function condenseRatchetTreeAfterRemove(tree) {
  return extendRatchetTree(stripBlankNodes(tree));
}
function resolution(tree, nodeIndex) {
  const node = tree[nodeIndex];
  if (node === void 0) {
    if (isLeaf(nodeIndex)) {
      return [];
    }
    const l = left(nodeIndex);
    const r = right(nodeIndex);
    const leftRes = resolution(tree, l);
    const rightRes = resolution(tree, r);
    return [...leftRes, ...rightRes];
  }
  if (isLeaf(nodeIndex)) {
    return [nodeIndex];
  }
  const unmerged = node.nodeType === "parent" ? node.parent.unmergedLeaves : [];
  return [nodeIndex, ...unmerged.map((u) => leafToNodeIndex(toLeafIndex(u)))];
}
function filteredDirectPathAndCopathResolution(leafIndex, tree) {
  const leafNodeIndex = leafToNodeIndex(leafIndex);
  const lWidth = leafWidth(tree.length);
  const cp = copath(leafNodeIndex, lWidth);
  return directPath(leafNodeIndex, lWidth).reduce(
    (acc, cur, n) => {
      const r = resolution(tree, cp[n]);
      if (r.length === 0) return acc;
      else return [...acc, { nodeIndex: cur, resolution: r }];
    },
    []
  );
}
function removeLeaves(tree, leafIndices) {
  const copy = tree.slice();
  function shouldBeRemoved(leafIndex) {
    return leafIndices.find((x) => leafIndex === x) !== void 0;
  }
  for (const [i, n] of tree.entries()) {
    if (n !== void 0) {
      const nodeIndex = toNodeIndex(i);
      if (isLeaf(nodeIndex) && shouldBeRemoved(nodeToLeafIndex(nodeIndex))) {
        copy[i] = void 0;
      } else if (n.nodeType === "parent") {
        copy[i] = {
          ...n,
          parent: { ...n.parent, unmergedLeaves: n.parent.unmergedLeaves.filter((l) => !shouldBeRemoved(l)) }
        };
      }
    }
  }
  return condenseRatchetTreeAfterRemove(copy);
}
function traverseToRoot(tree, leafIndex, f) {
  const rootIndex = root(leafWidth(tree.length));
  let currentIndex = leafToNodeIndex(leafIndex);
  while (currentIndex != rootIndex) {
    currentIndex = parent(currentIndex, leafWidth(tree.length));
    const currentNode = tree[currentIndex];
    if (currentNode !== void 0) {
      if (currentNode.nodeType === "leaf") {
        throw new InternalError("Expected parent node");
      }
      const result = f(currentIndex, currentNode.parent);
      if (result !== void 0) {
        return [result, currentIndex];
      }
    }
  }
}
function findFirstNonBlankAncestor(tree, nodeIndex) {
  return traverseToRoot(tree, nodeToLeafIndex(nodeIndex), (nodeIndex2, _node) => nodeIndex2)?.[0] ?? root(leafWidth(tree.length));
}
function findLeafIndex(tree, leaf) {
  const foundIndex = tree.findIndex((node, nodeIndex) => {
    if (isLeaf(toNodeIndex(nodeIndex)) && node !== void 0) {
      if (node.nodeType === "parent") throw new InternalError("Found parent node in leaf node position");
      return constantTimeEqual(encode(leafNodeEncoder)(node.leaf), encode(leafNodeEncoder)(leaf));
    }
    return false;
  });
  return foundIndex === -1 ? void 0 : nodeToLeafIndex(toNodeIndex(foundIndex));
}
function getSignaturePublicKeyFromLeafIndex(ratchetTree, leafIndex) {
  const leafNode = ratchetTree[leafToNodeIndex(leafIndex)];
  if (leafNode === void 0 || leafNode.nodeType === "parent")
    throw new ValidationError("Unable to find leafnode for leafIndex");
  return leafNode.leaf.signaturePublicKey;
}

// ts-mls/src/treeHash.ts
var leafNodeHashInputEncoder = contramapBufferEncoders(
  [nodeTypeEncoder, uint32Encoder, optionalEncoder(leafNodeEncoder)],
  (input) => [input.nodeType, input.leafIndex, input.leafNode]
);
var encodeLeafNodeHashInput = encode(leafNodeHashInputEncoder);
var decodeLeafNodeHashInput = mapDecoders(
  [decodeUint32, decodeOptional(decodeLeafNode)],
  (leafIndex, leafNode) => ({
    nodeType: "leaf",
    leafIndex,
    leafNode
  })
);
var parentNodeHashInputEncoder = contramapBufferEncoders(
  [nodeTypeEncoder, optionalEncoder(parentNodeEncoder), varLenDataEncoder, varLenDataEncoder],
  (input) => [input.nodeType, input.parentNode, input.leftHash, input.rightHash]
);
var encodeParentNodeHashInput = encode(parentNodeHashInputEncoder);
var decodeParentNodeHashInput = mapDecoders(
  [decodeOptional(decodeParentNode), decodeVarLenData, decodeVarLenData],
  (parentNode, leftHash, rightHash) => ({
    nodeType: "parent",
    parentNode,
    leftHash,
    rightHash
  })
);
var treeHashInputEncoder = (input) => {
  switch (input.nodeType) {
    case "leaf":
      return leafNodeHashInputEncoder(input);
    case "parent":
      return parentNodeHashInputEncoder(input);
  }
};
var encodeTreeHashInput = encode(treeHashInputEncoder);
var decodeTreeHashInput = flatMapDecoder(
  decodeNodeType,
  (nodeType) => {
    switch (nodeType) {
      case "leaf":
        return decodeLeafNodeHashInput;
      case "parent":
        return decodeParentNodeHashInput;
    }
  }
);
async function treeHashRoot(tree, h) {
  return treeHash(tree, rootFromNodeWidth(tree.length), h);
}
async function treeHash(tree, subtreeIndex, h) {
  if (isLeaf(subtreeIndex)) {
    const leafNode = tree[subtreeIndex];
    if (leafNode?.nodeType === "parent") throw new InternalError("Somehow found parent node in leaf position");
    const input = encode(leafNodeHashInputEncoder)({
      nodeType: "leaf",
      leafIndex: nodeToLeafIndex(subtreeIndex),
      leafNode: leafNode?.leaf
    });
    return await h.digest(input);
  } else {
    const parentNode = tree[subtreeIndex];
    if (parentNode?.nodeType === "leaf") throw new InternalError("Somehow found leaf node in parent position");
    const leftHash = await treeHash(tree, left(subtreeIndex), h);
    const rightHash = await treeHash(tree, right(subtreeIndex), h);
    const input = {
      nodeType: "parent",
      parentNode: parentNode?.parent,
      leftHash,
      rightHash
    };
    return await h.digest(encode(parentNodeHashInputEncoder)(input));
  }
}

// ts-mls/src/parentHash.ts
var parentHashInputEncoder = contramapBufferEncoders(
  [varLenDataEncoder, varLenDataEncoder, varLenDataEncoder],
  (i) => [i.encryptionKey, i.parentHash, i.originalSiblingTreeHash]
);
var encodeParentHashInput = encode(parentHashInputEncoder);
var decodeParentHashInput = mapDecoders(
  [decodeVarLenData, decodeVarLenData, decodeVarLenData],
  (encryptionKey, parentHash, originalSiblingTreeHash) => ({
    encryptionKey,
    parentHash,
    originalSiblingTreeHash
  })
);
function validateParentHashCoverage(parentIndices, coverage) {
  for (const index of parentIndices) {
    if ((coverage[index] ?? 0) !== 1) {
      return false;
    }
  }
  return true;
}
async function verifyParentHashes(tree, h) {
  const rootNode = tree[root(leafWidth(tree.length))];
  if (rootNode?.nodeType === "parent" && rootNode.parent.parentHash.length !== 0) return false;
  const parentNodes = tree.reduce((acc, cur, index) => {
    if (cur !== void 0 && cur.nodeType === "parent") {
      return [...acc, index];
    } else return acc;
  }, []);
  if (parentNodes.length === 0) return true;
  const coverage = await parentHashCoverage(tree, h);
  return validateParentHashCoverage(parentNodes, coverage);
}
function parentHashCoverage(tree, h) {
  return tree.reduce(
    async (acc, node, nodeIndex) => {
      let currentIndex = toNodeIndex(nodeIndex);
      if (!isLeaf(currentIndex) || node === void 0) return acc;
      let updated = { ...await acc };
      const rootIndex = root(leafWidth(tree.length));
      while (currentIndex !== rootIndex) {
        const currentNode = tree[currentIndex];
        if (currentNode === void 0) break;
        const [parentHash, parentHashNodeIndex] = await calculateParentHash(tree, currentIndex, h);
        if (parentHashNodeIndex === void 0) {
          throw new InternalError("Reached root before completing parent hash coverage");
        }
        const expectedParentHash = getParentHash(currentNode);
        if (expectedParentHash !== void 0 && constantTimeEqual(parentHash, expectedParentHash) && parentHashResolutionMatches(tree, currentIndex, parentHashNodeIndex)) {
          const newCount = (updated[parentHashNodeIndex] ?? 0) + 1;
          updated = { ...updated, [parentHashNodeIndex]: newCount };
        } else {
          break;
        }
        currentIndex = parentHashNodeIndex;
      }
      return updated;
    },
    Promise.resolve({})
  );
}
function parentHashResolutionMatches(tree, nodeIndex, parentIndex) {
  const parent2 = tree[parentIndex];
  if (parent2?.nodeType !== "parent") return false;
  const childIndex = nodeIndex < parentIndex ? left(parentIndex) : right(parentIndex);
  const childResolution = new Set(resolution(tree, childIndex));
  if (!childResolution.delete(nodeIndex)) return false;
  const unmergedUnderChild = new Set(
    parent2.parent.unmergedLeaves.map((index) => leafToNodeIndex(toLeafIndex(index))).filter((index) => index === childIndex || isAncestor(index, childIndex, tree.length))
  );
  return childResolution.size === unmergedUnderChild.size && [...childResolution].every((index) => unmergedUnderChild.has(index));
}
function getParentHash(node) {
  if (node.nodeType === "parent") return node.parent.parentHash;
  else if (node.leaf.leafNodeSource === "commit") return node.leaf.parentHash;
}
async function calculateParentHash(tree, nodeIndex, h) {
  const rootIndex = root(leafWidth(tree.length));
  if (nodeIndex === rootIndex) {
    return [new Uint8Array(), void 0];
  }
  const parentNodeIndex = findFirstNonBlankAncestor(tree, nodeIndex);
  const parentNode = tree[parentNodeIndex];
  if (parentNodeIndex === rootIndex && parentNode === void 0) {
    return [new Uint8Array(), parentNodeIndex];
  }
  const siblingIndex = nodeIndex < parentNodeIndex ? right(parentNodeIndex) : left(parentNodeIndex);
  if (parentNode === void 0 || parentNode.nodeType === "leaf")
    throw new InternalError("Expected non-blank parent Node");
  const removedUnmerged = removeLeaves(tree, parentNode.parent.unmergedLeaves);
  const originalSiblingTreeHash = await treeHash(removedUnmerged, siblingIndex, h);
  const input = {
    encryptionKey: parentNode.parent.hpkePublicKey,
    parentHash: parentNode.parent.parentHash,
    originalSiblingTreeHash
  };
  return [await h.digest(encode(parentHashInputEncoder)(input)), parentNodeIndex];
}

// ts-mls/src/pathSecrets.ts
async function deriveNodeKeyPair(pathSecret, cs) {
  const nodeSecret = await deriveSecret(pathSecret, "node", cs.kdf);
  try {
    return await cs.hpke.deriveKeyPair(nodeSecret);
  } finally {
    zeroOutUint8Array(nodeSecret);
  }
}
function pathToPathSecrets(pathSecrets) {
  return pathSecrets.reduce(
    (acc, cur) => ({
      ...acc,
      [cur.nodeIndex]: cur.secret
    }),
    {}
  );
}
async function getCommitSecret(tree, nodeIndex, pathSecret, kdf) {
  const rootIndex = root(leafWidth(tree.length));
  const path = await pathToRoot(tree, nodeIndex, pathSecret, kdf);
  try {
    const rootSecret = path[rootIndex];
    if (rootSecret === void 0) throw new InternalError("Could not find secret for root");
    return await deriveSecret(rootSecret, "path", kdf);
  } finally {
    wipeDerivedPathSecrets(path, pathSecret);
  }
}
async function pathToRoot(tree, nodeIndex, pathSecret, kdf) {
  const rootIndex = root(leafWidth(tree.length));
  let currentIndex = nodeIndex;
  const pathSecrets = { [nodeIndex]: pathSecret };
  try {
    while (currentIndex !== rootIndex) {
      const nextIndex = findFirstNonBlankAncestor(tree, currentIndex);
      const nextSecret = await deriveSecret(pathSecrets[currentIndex], "path", kdf);
      pathSecrets[nextIndex] = nextSecret;
      currentIndex = nextIndex;
    }
    return pathSecrets;
  } catch (error) {
    wipeDerivedPathSecrets(pathSecrets, pathSecret);
    throw error;
  }
}
function wipeDerivedPathSecrets(path, initialSecret) {
  for (const secret of Object.values(path)) {
    if (secret !== initialSecret) zeroOutUint8Array(secret);
  }
}

// ts-mls/src/hpkeCiphertext.ts
var hpkeCiphertextEncoder = contramapBufferEncoders(
  [varLenDataEncoder, varLenDataEncoder],
  (egs) => [egs.kemOutput, egs.ciphertext]
);
var encodeHpkeCiphertext = encode(hpkeCiphertextEncoder);
var decodeHpkeCiphertext = mapDecoders(
  [decodeVarLenData, decodeVarLenData],
  (kemOutput, ciphertext) => ({ kemOutput, ciphertext })
);

// ts-mls/src/updatePath.ts
var updatePathNodeEncoder = contramapBufferEncoders(
  [varLenDataEncoder, varLenTypeEncoder(hpkeCiphertextEncoder)],
  (node) => [node.hpkePublicKey, node.encryptedPathSecret]
);
var encodeUpdatePathNode = encode(updatePathNodeEncoder);
var decodeUpdatePathNode = mapDecoders(
  [decodeVarLenData, decodeVarLenType(decodeHpkeCiphertext)],
  (hpkePublicKey, encryptedPathSecret) => ({ hpkePublicKey, encryptedPathSecret })
);
var updatePathEncoder = contramapBufferEncoders(
  [leafNodeEncoder, varLenTypeEncoder(updatePathNodeEncoder)],
  (path) => [path.leafNode, path.nodes]
);
var encodeUpdatePath = encode(updatePathEncoder);
var decodeUpdatePath = mapDecoders(
  [decodeLeafNodeCommit, decodeVarLenType(decodeUpdatePathNode)],
  (leafNode, nodes) => ({ leafNode, nodes })
);
async function createUpdatePath(originalTree, senderLeafIndex, groupContext, signaturePrivateKey, cs, excludeNodes = []) {
  const originalLeafNode = originalTree[leafToNodeIndex(senderLeafIndex)];
  if (originalLeafNode === void 0 || originalLeafNode.nodeType === "parent")
    throw new InternalError("Expected non-blank leaf node");
  const leafPathSecret = cs.rng.randomBytes(cs.kdf.size);
  const pathSecrets = [];
  let leafPrivateKey;
  try {
    const leafKeypair = await deriveNodeKeyPair(leafPathSecret, cs);
    leafPrivateKey = leafKeypair.privateKey;
    const fdp = filteredDirectPathAndCopathResolution(senderLeafIndex, originalTree);
    const copy = originalTree.slice();
    blankStructuralDirectPath(copy, senderLeafIndex);
    await applyInitialTreeUpdate(fdp, leafPathSecret, copy, cs, new Set(excludeNodes), pathSecrets);
    const treeWithHashes = await insertParentHashes(fdp, copy, cs);
    const leafParentHash = await calculateParentHash(treeWithHashes, leafToNodeIndex(senderLeafIndex), cs.hash);
    const updatedLeafNodeTbs = {
      leafNodeSource: "commit",
      hpkePublicKey: await cs.hpke.exportPublicKey(leafKeypair.publicKey),
      extensions: originalLeafNode.leaf.extensions,
      capabilities: originalLeafNode.leaf.capabilities,
      credential: originalLeafNode.leaf.credential,
      signaturePublicKey: originalLeafNode.leaf.signaturePublicKey,
      parentHash: leafParentHash[0],
      groupId: groupContext.groupId,
      leafIndex: senderLeafIndex
    };
    const updatedLeafNode = await signLeafNodeCommit(updatedLeafNodeTbs, signaturePrivateKey, cs.signature);
    treeWithHashes[leafToNodeIndex(senderLeafIndex)] = {
      nodeType: "leaf",
      leaf: updatedLeafNode
    };
    const updatedTreeHash = await treeHashRoot(treeWithHashes, cs.hash);
    const updatedGroupContext = {
      ...groupContext,
      treeHash: updatedTreeHash,
      epoch: groupContext.epoch + 1n
    };
    const updatePathNodes = [];
    for (const pathSecret of pathSecrets) {
      updatePathNodes.push(await encryptSecretForPath(originalTree, treeWithHashes, updatedGroupContext, cs, pathSecret));
    }
    const updatePath = { leafNode: updatedLeafNode, nodes: updatePathNodes };
    return [treeWithHashes, updatePath, pathSecrets, await cs.hpke.exportPrivateKey(leafPrivateKey)];
  } catch (error) {
    for (const { secret } of pathSecrets) zeroOutUint8Array(secret);
    throw error;
  } finally {
    if (leafPrivateKey !== void 0) cs.hpke.destroyPrivateKey?.(leafPrivateKey);
    zeroOutUint8Array(leafPathSecret);
  }
}
async function encryptSecretForPath(originalTree, updatedTree, updatedGroupContext, cs, pathSecret) {
  const hpkePublicKey = getHpkePublicKey(updatedTree[pathSecret.nodeIndex]);
  const encryptedPathSecret = [];
  for (const nodeIndex of pathSecret.sendTo) {
    const { ct, enc } = await encryptWithLabel(
      await cs.hpke.importPublicKey(getHpkePublicKey(originalTree[nodeIndex])),
      "UpdatePathNode",
      encode(groupContextEncoder)(updatedGroupContext),
      pathSecret.secret,
      cs.hpke
    );
    encryptedPathSecret.push({ ciphertext: ct, kemOutput: enc });
  }
  return { hpkePublicKey, encryptedPathSecret };
}
async function insertParentHashes(fdp, tree, cs) {
  for (let x = fdp.length - 1; x >= 0; x--) {
    const { nodeIndex } = fdp[x];
    const parentHash = await calculateParentHash(tree, nodeIndex, cs.hash);
    const currentNode = tree[nodeIndex];
    if (currentNode === void 0 || currentNode.nodeType === "leaf")
      throw new InternalError("Expected non-blank parent node");
    const updatedNode = { nodeType: "parent", parent: { ...currentNode.parent, parentHash: parentHash[0] } };
    tree[nodeIndex] = updatedNode;
  }
  return tree;
}
async function applyInitialTreeUpdate(fdp, leafPathSecret, tree, cs, excludeNodes, pathSecrets) {
  let previous = leafPathSecret;
  for (const { nodeIndex, resolution: resolution2 } of fdp) {
    const secret = await deriveSecret(previous, "path", cs.kdf);
    const sendTo = excludeNodes.size === 0 ? resolution2 : resolution2.filter((index) => !excludeNodes.has(index));
    pathSecrets.push({ nodeIndex, secret, sendTo });
    previous = secret;
    const { privateKey, publicKey } = await deriveNodeKeyPair(secret, cs);
    try {
      tree[nodeIndex] = {
        nodeType: "parent",
        parent: {
          hpkePublicKey: await cs.hpke.exportPublicKey(publicKey),
          parentHash: new Uint8Array(),
          unmergedLeaves: []
        }
      };
    } finally {
      cs.hpke.destroyPrivateKey?.(privateKey);
    }
  }
}
function blankStructuralDirectPath(tree, senderLeafIndex) {
  for (const nodeIndex of directPath(leafToNodeIndex(senderLeafIndex), leafWidth(tree.length))) {
    tree[nodeIndex] = void 0;
  }
}
function firstCommonAncestor(tree, leafIndex, senderLeafIndex) {
  const fdp = filteredDirectPathAndCopathResolution(senderLeafIndex, tree);
  for (const { nodeIndex } of fdp) {
    if (isAncestor(leafToNodeIndex(leafIndex), nodeIndex, tree.length)) {
      return nodeIndex;
    }
  }
  throw new ValidationError("Could not find common ancestor");
}

// ts-mls/src/commit.ts
var commitEncoder = contramapBufferEncoders(
  [varLenTypeEncoder(proposalOrRefEncoder), optionalEncoder(updatePathEncoder)],
  (commit) => [commit.proposals, commit.path]
);
var encodeCommit = encode(commitEncoder);
var decodeCommit = mapDecoders(
  [decodeVarLenType(decodeProposalOrRef), decodeOptional(decodeUpdatePath)],
  (proposals, path) => ({ proposals, path })
);

// ts-mls/src/contentType.ts
var contentTypes = {
  application: 1,
  proposal: 2,
  commit: 3
};
var contentTypeEncoder = contramapBufferEncoder(
  uint8Encoder,
  (t) => contentTypes[t]
);
var encodeContentType = encode(contentTypeEncoder);
var decodeContentType = mapDecoderOption(decodeUint8, enumNumberToKey(contentTypes));

// ts-mls/src/wireformat.ts
var wireformats = {
  mls_public_message: 1,
  mls_private_message: 2,
  mls_welcome: 3,
  mls_group_info: 4,
  mls_key_package: 5
};
var wireformatEncoder = (s) => contramapBufferEncoder(uint16Encoder, (t) => wireformats[t])(s);
var encodeWireformat = encode(wireformatEncoder);
var decodeWireformat = mapDecoderOption(decodeUint16, enumNumberToKey(wireformats));

// ts-mls/src/sender.ts
var senderTypes = {
  member: 1,
  external: 2,
  new_member_proposal: 3,
  new_member_commit: 4
};
var senderTypeEncoder = contramapBufferEncoder(
  uint8Encoder,
  (t) => senderTypes[t]
);
var encodeSenderType = encode(senderTypeEncoder);
var decodeSenderType = mapDecoderOption(decodeUint8, enumNumberToKey(senderTypes));
var senderEncoder = (s) => {
  switch (s.senderType) {
    case "member":
      return contramapBufferEncoders(
        [senderTypeEncoder, uint32Encoder],
        (s2) => [s2.senderType, s2.leafIndex]
      )(s);
    case "external":
      return contramapBufferEncoders(
        [senderTypeEncoder, uint32Encoder],
        (s2) => [s2.senderType, s2.senderIndex]
      )(s);
    case "new_member_proposal":
    case "new_member_commit":
      return senderTypeEncoder(s.senderType);
  }
};
var encodeSender = encode(senderEncoder);
var decodeSender = flatMapDecoder(decodeSenderType, (senderType) => {
  switch (senderType) {
    case "member":
      return mapDecoder(decodeUint32, (leafIndex) => ({
        senderType,
        leafIndex
      }));
    case "external":
      return mapDecoder(decodeUint32, (senderIndex) => ({
        senderType,
        senderIndex
      }));
    case "new_member_proposal":
      return mapDecoder(
        () => [void 0, 0],
        () => ({
          senderType
        })
      );
    case "new_member_commit":
      return mapDecoder(
        () => [void 0, 0],
        () => ({
          senderType
        })
      );
  }
});
var reuseGuardEncoder = (g) => [
  4,
  (offset, buffer) => {
    const view = new Uint8Array(buffer, offset, 4);
    view.set(g, 0);
  }
];
var encodeReuseGuard = encode(reuseGuardEncoder);
var decodeReuseGuard = (b, offset) => {
  return [b.subarray(offset, offset + 4), 4];
};
var senderDataEncoder = contramapBufferEncoders(
  [uint32Encoder, uint32Encoder, reuseGuardEncoder],
  (s) => [s.leafIndex, s.generation, s.reuseGuard]
);
var encodeSenderData = encode(senderDataEncoder);
var decodeSenderData = mapDecoders(
  [decodeUint32, decodeUint32, decodeReuseGuard],
  (leafIndex, generation, reuseGuard) => ({
    leafIndex,
    generation,
    reuseGuard
  })
);
var senderDataAADEncoder = contramapBufferEncoders(
  [varLenDataEncoder, uint64Encoder, contentTypeEncoder],
  (aad) => [aad.groupId, aad.epoch, aad.contentType]
);
var encodeSenderDataAAD = encode(senderDataAADEncoder);
var decodeSenderDataAAD = mapDecoders(
  [decodeVarLenData, decodeUint64, decodeContentType],
  (groupId, epoch, contentType) => ({
    groupId,
    epoch,
    contentType
  })
);
function sampleCiphertext(cs, ciphertext) {
  return ciphertext.length < cs.kdf.size ? ciphertext : ciphertext.subarray(0, cs.kdf.size);
}
async function expandSenderDataKey(cs, senderDataSecret, ciphertext) {
  const ciphertextSample = sampleCiphertext(cs, ciphertext);
  const keyLength = cs.hpke.keyLength;
  return await expandWithLabel(senderDataSecret, "key", ciphertextSample, keyLength, cs.kdf);
}
async function expandSenderDataNonce(cs, senderDataSecret, ciphertext) {
  const ciphertextSample = sampleCiphertext(cs, ciphertext);
  const keyLength = cs.hpke.nonceLength;
  return await expandWithLabel(senderDataSecret, "nonce", ciphertextSample, keyLength, cs.kdf);
}

// ts-mls/src/framedContent.ts
var framedContentApplicationDataEncoder = contramapBufferEncoders(
  [contentTypeEncoder, varLenDataEncoder],
  (f) => [f.contentType, f.applicationData]
);
var encodeFramedContentApplicationData = encode(
  framedContentApplicationDataEncoder
);
var framedContentProposalDataEncoder = contramapBufferEncoders(
  [contentTypeEncoder, proposalEncoder],
  (f) => [f.contentType, f.proposal]
);
var encodeFramedContentProposalData = encode(
  framedContentProposalDataEncoder
);
var framedContentCommitDataEncoder = contramapBufferEncoders(
  [contentTypeEncoder, commitEncoder],
  (f) => [f.contentType, f.commit]
);
var encodeFramedContentCommitData = encode(framedContentCommitDataEncoder);
var framedContentInfoEncoder = (fc) => {
  switch (fc.contentType) {
    case "application":
      return framedContentApplicationDataEncoder(fc);
    case "proposal":
      return framedContentProposalDataEncoder(fc);
    case "commit":
      return framedContentCommitDataEncoder(fc);
  }
};
var encodeFramedContentInfo = encode(framedContentInfoEncoder);
var decodeFramedContentApplicationData = mapDecoder(
  decodeVarLenData,
  (applicationData) => ({ contentType: "application", applicationData })
);
var decodeFramedContentProposalData = mapDecoder(
  decodeProposal,
  (proposal) => ({ contentType: "proposal", proposal })
);
var decodeFramedContentCommitData = mapDecoder(decodeCommit, (commit) => ({
  contentType: "commit",
  commit
}));
var decodeFramedContentInfo = flatMapDecoder(
  decodeContentType,
  (contentType) => {
    switch (contentType) {
      case "application":
        return decodeFramedContentApplicationData;
      case "proposal":
        return decodeFramedContentProposalData;
      case "commit":
        return decodeFramedContentCommitData;
    }
  }
);
function toTbs2(content, wireformat, context) {
  return { protocolVersion: context.version, wireformat, content, senderType: content.sender.senderType, context };
}
var framedContentEncoder = contramapBufferEncoders(
  [varLenDataEncoder, uint64Encoder, senderEncoder, varLenDataEncoder, framedContentInfoEncoder],
  (fc) => [fc.groupId, fc.epoch, fc.sender, fc.authenticatedData, fc]
);
var encodeFramedContent = encode(framedContentEncoder);
var decodeFramedContent = mapDecoders(
  [decodeVarLenData, decodeUint64, decodeSender, decodeVarLenData, decodeFramedContentInfo],
  (groupId, epoch, sender, authenticatedData, info) => ({
    groupId,
    epoch,
    sender,
    authenticatedData,
    ...info
  })
);
var senderInfoEncoder = (info) => {
  switch (info.senderType) {
    case "member":
    case "new_member_commit":
      return groupContextEncoder(info.context);
    case "external":
    case "new_member_proposal":
      return encVoid;
  }
};
var encodeSenderInfo = encode(senderInfoEncoder);
var framedContentTBSEncoder = contramapBufferEncoders(
  [protocolVersionEncoder, wireformatEncoder, framedContentEncoder, senderInfoEncoder],
  (f) => [f.protocolVersion, f.wireformat, f.content, f]
);
var encodeFramedContentTBS = encode(framedContentTBSEncoder);
var encodeFramedContentAuthDataContent = (authData) => {
  switch (authData.contentType) {
    case "commit":
      return encodeFramedContentAuthDataCommit(authData);
    case "application":
    case "proposal":
      return encVoid;
  }
};
var encodeFramedContentAuthDataCommit = contramapBufferEncoder(
  varLenDataEncoder,
  (data) => data.confirmationTag
);
var framedContentAuthDataEncoder = contramapBufferEncoders(
  [varLenDataEncoder, encodeFramedContentAuthDataContent],
  (d) => [d.signature, d]
);
var encodeFramedContentAuthData = encode(framedContentAuthDataEncoder);
var decodeFramedContentAuthDataCommit = mapDecoder(
  decodeVarLenData,
  (confirmationTag) => ({
    contentType: "commit",
    confirmationTag
  })
);
function decodeFramedContentAuthData(contentType) {
  switch (contentType) {
    case "commit":
      return mapDecoders([decodeVarLenData, decodeFramedContentAuthDataCommit], (signature, commitData) => ({
        signature,
        ...commitData
      }));
    case "application":
    case "proposal":
      return mapDecoder(decodeVarLenData, (signature) => ({
        signature,
        contentType
      }));
  }
}
async function verifyFramedContentSignature(signKey, wireformat, content, auth, context, s) {
  const encoded = encode(framedContentTBSEncoder)(toTbs2(content, wireformat, context));
  try {
    return await verifyWithLabel(signKey, "FramedContentTBS", encoded, auth.signature, s);
  } finally {
    encoded.fill(0);
  }
}
async function signFramedContentTBS(signKey, tbs, s) {
  const encoded = encode(framedContentTBSEncoder)(tbs);
  try {
    return await signWithLabel(signKey, "FramedContentTBS", encoded, s);
  } finally {
    encoded.fill(0);
  }
}
async function signFramedContentApplicationOrProposal(signKey, tbs, cs) {
  const signature = await signFramedContentTBS(signKey, tbs, cs.signature);
  return {
    contentType: tbs.content.contentType,
    signature
  };
}
function createConfirmationTag(confirmationKey, confirmedTranscriptHash, h) {
  return h.mac(confirmationKey, confirmedTranscriptHash);
}
async function createContentCommitSignature(groupContext, wireformat, c, sender, authenticatedData, signKey, s) {
  const tbs = {
    protocolVersion: groupContext.version,
    wireformat,
    content: {
      contentType: "commit",
      commit: c,
      groupId: groupContext.groupId,
      epoch: groupContext.epoch,
      sender,
      authenticatedData
    },
    senderType: "member",
    context: groupContext
  };
  const signature = await signFramedContentTBS(signKey, tbs, s);
  return { framedContent: tbs.content, signature };
}

// ts-mls/src/authenticatedContent.ts
var authenticatedContentEncoder = contramapBufferEncoders(
  [wireformatEncoder, framedContentEncoder, framedContentAuthDataEncoder],
  (a) => [a.wireformat, a.content, a.auth]
);
var encodeAuthenticatedContent = encode(authenticatedContentEncoder);
var decodeAuthenticatedContent = mapDecoders(
  [
    decodeWireformat,
    flatMapDecoder(decodeFramedContent, (content) => {
      return mapDecoder(decodeFramedContentAuthData(content.contentType), (auth) => ({ content, auth }));
    })
  ],
  (wireformat, contentAuth) => ({
    wireformat,
    ...contentAuth
  })
);
var authenticatedContentTBMEncoder = contramapBufferEncoders(
  [framedContentTBSEncoder, framedContentAuthDataEncoder],
  (t) => [t.contentTbs, t.auth]
);
var encodeAuthenticatedContentTBM = encode(authenticatedContentTBMEncoder);
function createMembershipTag(membershipKey, tbm, h) {
  return h.mac(membershipKey, encode(authenticatedContentTBMEncoder)(tbm));
}

// ts-mls/src/groupInfo.ts
var groupInfoTBSEncoder = contramapBufferEncoders(
  [groupContextEncoder, varLenTypeEncoder(extensionEncoder), varLenDataEncoder, uint32Encoder],
  (g) => [g.groupContext, g.extensions, g.confirmationTag, g.signer]
);
var encodeGroupInfoTBS = encode(groupInfoTBSEncoder);
var decodeGroupInfoTBS = mapDecoders(
  [decodeGroupContext, decodeVarLenType(decodeExtension), decodeVarLenData, decodeUint32],
  (groupContext, extensions, confirmationTag, signer) => ({
    groupContext,
    extensions,
    confirmationTag,
    signer
  })
);
var groupInfoEncoder = contramapBufferEncoders(
  [groupInfoTBSEncoder, varLenDataEncoder],
  (g) => [g, g.signature]
);
var encodeGroupInfo = encode(groupInfoEncoder);
var decodeGroupInfo = mapDecoders(
  [decodeGroupInfoTBS, decodeVarLenData],
  (tbs, signature) => ({
    ...tbs,
    signature
  })
);
function ratchetTreeFromExtension(info) {
  const treeExtension = info.extensions.find((ex) => ex.extensionType === "ratchet_tree");
  if (treeExtension !== void 0) {
    const tree = decodeExact(decodeRatchetTree, treeExtension.extensionData);
    if (tree === void 0) throw new CodecError("Could not decode RatchetTree");
    return tree;
  }
}
async function signGroupInfo(tbs, privateKey, s) {
  const signature = await signWithLabel(privateKey, "GroupInfoTBS", encode(groupInfoTBSEncoder)(tbs), s);
  return { ...tbs, signature };
}
function verifyGroupInfoSignature(gi, publicKey, s) {
  return verifyWithLabel(publicKey, "GroupInfoTBS", encode(groupInfoTBSEncoder)(gi), gi.signature, s);
}
async function verifyGroupInfoConfirmationTag(gi, joinerSecret, pskSecret, cs) {
  const epochSecret = await extractEpochSecret(gi.groupContext, joinerSecret, cs.kdf, pskSecret);
  let key;
  try {
    key = await deriveSecret(epochSecret, "confirm", cs.kdf);
    return await cs.hash.verifyMac(key, gi.confirmationTag, gi.groupContext.confirmedTranscriptHash);
  } finally {
    zeroOutUint8Array(epochSecret);
    if (key !== void 0) zeroOutUint8Array(key);
  }
}
async function extractWelcomeSecret(joinerSecret, pskSecret, kdf) {
  const extracted = await kdf.extract(joinerSecret, pskSecret);
  try {
    return await deriveSecret(extracted, "welcome", kdf);
  } finally {
    zeroOutUint8Array(extracted);
  }
}

// ts-mls/src/keySchedule.ts
var keyScheduleEncoder = contramapBufferEncoders(
  [
    varLenDataEncoder,
    varLenDataEncoder,
    varLenDataEncoder,
    varLenDataEncoder,
    varLenDataEncoder,
    varLenDataEncoder,
    varLenDataEncoder,
    varLenDataEncoder,
    varLenDataEncoder,
    varLenDataEncoder
  ],
  (ks) => [
    new Uint8Array(),
    ks.senderDataSecret,
    new Uint8Array(),
    ks.exporterSecret,
    ks.externalSecret,
    ks.confirmationKey,
    ks.membershipKey,
    ks.resumptionPsk,
    ks.epochAuthenticator,
    ks.initSecret
  ]
);
var encodeKeySchedule = encode(keyScheduleEncoder);
var decodeKeySchedule = mapDecoders(
  [
    decodeVarLenData,
    decodeVarLenData,
    decodeVarLenData,
    decodeVarLenData,
    decodeVarLenData,
    decodeVarLenData,
    decodeVarLenData,
    decodeVarLenData,
    decodeVarLenData,
    decodeVarLenData
  ],
  (_epochSecret, senderDataSecret, _encryptionSecret, exporterSecret, externalSecret, confirmationKey, membershipKey, resumptionPsk, epochAuthenticator, initSecret) => ({
    senderDataSecret,
    exporterSecret,
    externalSecret,
    confirmationKey,
    membershipKey,
    resumptionPsk,
    epochAuthenticator,
    initSecret
  })
);
async function deriveKeySchedule(joinerSecret, pskSecret, groupContext, kdf) {
  const epochSecret = await extractEpochSecret(groupContext, joinerSecret, kdf, pskSecret);
  let encryptionSecret;
  try {
    encryptionSecret = await deriveSecret(epochSecret, "encryption", kdf);
    const keySchedule = await initializeKeySchedule(epochSecret, kdf);
    return [keySchedule, encryptionSecret];
  } catch (error) {
    if (encryptionSecret !== void 0) zeroOutUint8Array(encryptionSecret);
    throw error;
  } finally {
    zeroOutUint8Array(epochSecret);
  }
}
async function initializeKeySchedule(epochSecret, kdf) {
  const derived = [];
  async function derive(label) {
    const secret = await deriveSecret(epochSecret, label, kdf);
    derived.push(secret);
    return secret;
  }
  try {
    return {
      initSecret: await derive("init"),
      senderDataSecret: await derive("sender data"),
      exporterSecret: await derive("exporter"),
      externalSecret: await derive("external"),
      confirmationKey: await derive("confirm"),
      membershipKey: await derive("membership"),
      resumptionPsk: await derive("resumption"),
      epochAuthenticator: await derive("authentication")
    };
  } catch (error) {
    for (const secret of derived) zeroOutUint8Array(secret);
    throw error;
  }
}
async function initializeEpoch(initSecret, commitSecret, groupContext, pskSecret, kdf) {
  const joinerSecret = await extractJoinerSecret(groupContext, initSecret, commitSecret, kdf);
  let welcomeSecret;
  try {
    welcomeSecret = await extractWelcomeSecret(joinerSecret, pskSecret, kdf);
    const [keySchedule, encryptionSecret] = await deriveKeySchedule(joinerSecret, pskSecret, groupContext, kdf);
    return { welcomeSecret, joinerSecret, encryptionSecret, keySchedule };
  } catch (error) {
    zeroOutUint8Array(joinerSecret);
    if (welcomeSecret !== void 0) zeroOutUint8Array(welcomeSecret);
    throw error;
  }
}

// ts-mls/src/secretTree.ts
var generationKeyEncoder = contramapBufferEncoders(
  [varLenDataEncoder, varLenDataEncoder],
  ({ key, baseNonce }) => [key, baseNonce]
);
var decodeGenerationKey = mapDecoders(
  [decodeVarLenData, decodeVarLenData],
  (key, baseNonce) => ({ key, baseNonce })
);
var generationSecretEncoder = contramapBufferEncoders(
  [varLenDataEncoder, uint32Encoder, numberRecordEncoder(uint32Encoder, generationKeyEncoder)],
  (gs) => [gs.secret, gs.generation, gs.unusedGenerations]
);
var decodeGenerationSecret = mapDecoders(
  [decodeVarLenData, decodeUint32, decodeNumberRecord(decodeUint32, decodeGenerationKey)],
  (secret, generation, unusedGenerations) => ({
    secret,
    generation,
    unusedGenerations
  })
);
var secretTreeNodeEncoder = contramapBufferEncoders(
  [generationSecretEncoder, generationSecretEncoder],
  (node) => [node.handshake, node.application]
);
var decodeSecretTreeNode = mapDecoders(
  [decodeGenerationSecret, decodeGenerationSecret],
  (handshake, application) => ({
    handshake,
    application
  })
);
var secretTreeEncoder = varLenTypeEncoder(secretTreeNodeEncoder);
var decodeSecretTree = decodeVarLenType(decodeSecretTreeNode);
function allSecretTreeValues(tree) {
  const arr = [];
  for (const node of tree) {
    arr.push(node.application.secret);
    arr.push(node.handshake.secret);
    for (const gen of Object.values(node.application.unusedGenerations)) {
      arr.push(gen.key, gen.baseNonce);
    }
    for (const gen of Object.values(node.handshake.unusedGenerations)) {
      arr.push(gen.key, gen.baseNonce);
    }
  }
  return arr;
}
async function createSecretTree(leafWidth2, encryptionSecret, kdf) {
  const tree = new Array(nodeWidth(leafWidth2));
  const rootIndex = root(leafWidth2);
  tree[rootIndex] = encryptionSecret;
  const initialized = [];
  try {
    await deriveChildren(tree, rootIndex, kdf);
    const result = [];
    for (const secret of tree) {
      const application = await createRatchetRoot(secret, "application", kdf);
      initialized.push(application.secret);
      const handshake = await createRatchetRoot(secret, "handshake", kdf);
      initialized.push(handshake.secret);
      result.push({ application, handshake });
    }
    return result;
  } catch (error) {
    for (const secret of initialized) zeroOutUint8Array(secret);
    throw error;
  } finally {
    for (const secret of tree) {
      if (secret !== void 0 && secret !== encryptionSecret) zeroOutUint8Array(secret);
    }
  }
}
async function deriveChildren(tree, nodeIndex, kdf) {
  if (isLeaf(nodeIndex)) return tree;
  const l = left(nodeIndex);
  const r = right(nodeIndex);
  const parentSecret = tree[nodeIndex];
  if (parentSecret === void 0) throw new InternalError("Bad node index for secret tree");
  const leftSecret = await expandWithLabel(parentSecret, "tree", new TextEncoder().encode("left"), kdf.size, kdf);
  tree[l] = leftSecret;
  tree[r] = await expandWithLabel(parentSecret, "tree", new TextEncoder().encode("right"), kdf.size, kdf);
  return deriveChildren(await deriveChildren(tree, l, kdf), r, kdf);
}
async function deriveNonce(secret, generation, cs) {
  return await deriveTreeSecret(secret, "nonce", generation, cs.hpke.nonceLength, cs.kdf);
}
async function deriveKey(secret, generation, cs) {
  return await deriveTreeSecret(secret, "key", generation, cs.hpke.keyLength, cs.kdf);
}
function ratchetTransition() {
  const allocated = /* @__PURE__ */ new Set();
  const consumed = [];
  return {
    consumed,
    track(bytes) {
      allocated.add(bytes);
      return bytes;
    },
    consume(bytes) {
      if (allocated.delete(bytes)) zeroOutUint8Array(bytes);
      else consumed.push(bytes);
    },
    discard() {
      for (const bytes of allocated) zeroOutUint8Array(bytes);
      allocated.clear();
    }
  };
}
async function deriveGenerationKey(secret, generation, cs, transition) {
  const key = transition.track(await deriveKey(secret, generation, cs));
  const baseNonce = transition.track(await deriveNonce(secret, generation, cs));
  return { key, baseNonce };
}
function applyReuseGuard(nonce, reuseGuard) {
  if (nonce.length < 4 || reuseGuard.length !== 4) throw new ValidationError("Reuse guard or nonce incorrect length");
  for (let i = 0; i < 4; i++) nonce[i] ^= reuseGuard[i];
  return nonce;
}
async function advanceRatchet(current, generation, retain, cs, transition) {
  const oldest = generation - retain;
  const unusedGenerations = {};
  for (const [index, material2] of Object.entries(current.unusedGenerations)) {
    if (Number(index) < oldest) transition.consumed.push(material2.key, material2.baseNonce);
    else unusedGenerations[Number(index)] = material2;
  }
  let secret = current.secret;
  for (let index = current.generation; index < generation; index++) {
    if (index >= oldest) unusedGenerations[index] = await deriveGenerationKey(secret, index, cs, transition);
    const next2 = transition.track(await deriveTreeSecret(secret, "secret", index, cs.kdf.size, cs.kdf));
    transition.consume(secret);
    secret = next2;
  }
  const material = await deriveGenerationKey(secret, generation, cs, transition);
  const next = transition.track(await deriveTreeSecret(secret, "secret", generation, cs.kdf.size, cs.kdf));
  transition.consume(secret);
  return { state: { secret: next, generation: generation + 1, unusedGenerations }, material };
}
async function ratchetToGeneration(tree, senderData, contentType, config, cs) {
  const index = leafToNodeIndex(toLeafIndex(senderData.leafIndex));
  const node = tree[index];
  if (node === void 0) throw new InternalError("Bad node index for secret tree");
  const current = ratchetForContentType(node, contentType);
  const { generation, reuseGuard } = senderData;
  if (generation - current.generation > config.maximumForwardRatchetSteps)
    throw new ValidationError("Desired generation too far in the future");
  return prepareRatchet(tree, index, node, contentType, generation, reuseGuard, config.retainKeysForGenerations, cs);
}
async function consumeRatchet(tree, index, contentType, cs) {
  const node = tree[index];
  if (node === void 0) throw new InternalError("Bad node index for secret tree");
  const { generation } = ratchetForContentType(node, contentType);
  const reuseGuard = cs.rng.randomBytes(4);
  return prepareRatchet(tree, index, node, contentType, generation, reuseGuard, 0, cs);
}
async function prepareRatchet(tree, index, node, contentType, generation, reuseGuard, retain, cs) {
  const transition = ratchetTransition();
  const current = ratchetForContentType(node, contentType);
  try {
    let state;
    let key;
    let nonce;
    if (generation < current.generation) {
      const { [generation]: material, ...unusedGenerations } = current.unusedGenerations;
      if (material === void 0) throw new UnavailableGenerationError(index / 2);
      state = { ...current, unusedGenerations };
      key = material.key;
      nonce = transition.track(material.baseNonce.slice());
      transition.consumed.push(material.key, material.baseNonce);
    } else {
      const advanced = await advanceRatchet(current, generation, retain, cs, transition);
      state = advanced.state;
      key = advanced.material.key;
      nonce = advanced.material.baseNonce;
      transition.consumed.push(key);
    }
    applyReuseGuard(nonce, reuseGuard);
    transition.consumed.push(nonce);
    const newTree = tree.slice();
    newTree[index] = contentType === "application" ? { ...node, application: state } : { ...node, handshake: state };
    return { generation, reuseGuard, nonce, key, newTree, consumed: transition.consumed, discard: transition.discard };
  } catch (error) {
    transition.discard();
    throw error;
  }
}
function ratchetForContentType(node, contentType) {
  switch (contentType) {
    case "application":
      return node.application;
    case "proposal":
      return node.handshake;
    case "commit":
      return node.handshake;
  }
}
async function createRatchetRoot(node, label, kdf) {
  const secret = await expandWithLabel(node, label, new Uint8Array(), kdf.size, kdf);
  return { secret, generation: 0, unusedGenerations: {} };
}

// ts-mls/src/transcriptHash.ts
var confirmedTranscriptHashInputEncoder = contramapBufferEncoders(
  [wireformatEncoder, framedContentEncoder, varLenDataEncoder],
  (input) => [input.wireformat, input.content, input.signature]
);
var encodeConfirmedTranscriptHashInput = encode(
  confirmedTranscriptHashInputEncoder
);
var decodeConfirmedTranscriptHashInput = mapDecodersOption(
  [decodeWireformat, decodeFramedContent, decodeVarLenData],
  (wireformat, content, signature) => {
    if (content.contentType === "commit")
      return {
        wireformat,
        content,
        signature
      };
    else return void 0;
  }
);
function createConfirmedHash(interimTranscriptHash, input, hash) {
  const [len, write] = confirmedTranscriptHashInputEncoder(input);
  const buf = new ArrayBuffer(interimTranscriptHash.byteLength + len);
  const arr = new Uint8Array(buf);
  arr.set(interimTranscriptHash, 0);
  write(interimTranscriptHash.byteLength, buf);
  return hash.digest(arr);
}
function createInterimHash(confirmedHash, confirmationTag, hash) {
  const [len, write] = varLenDataEncoder(confirmationTag);
  const buf = new ArrayBuffer(confirmedHash.byteLength + len);
  const arr = new Uint8Array(buf);
  arr.set(confirmedHash, 0);
  write(confirmedHash.byteLength, buf);
  return hash.digest(arr);
}

// ts-mls/src/groupSecrets.ts
var groupSecretsEncoder = contramapBufferEncoders(
  [varLenDataEncoder, optionalEncoder(varLenDataEncoder), varLenTypeEncoder(pskIdEncoder)],
  (gs) => [gs.joinerSecret, gs.pathSecret, gs.psks]
);
var encodeGroupSecrets = encode(groupSecretsEncoder);
var decodeGroupSecrets = mapDecoders(
  [decodeVarLenData, decodeOptional(decodeVarLenData), decodeVarLenType(decodePskId)],
  (joinerSecret, pathSecret, psks) => ({ joinerSecret, pathSecret, psks })
);

// ts-mls/src/welcome.ts
var encryptedGroupSecretsEncoder = contramapBufferEncoders(
  [varLenDataEncoder, hpkeCiphertextEncoder],
  (egs) => [egs.newMember, egs.encryptedGroupSecrets]
);
var encodeEncryptedGroupSecrets = encode(encryptedGroupSecretsEncoder);
var decodeEncryptedGroupSecrets = mapDecoders(
  [decodeVarLenData, decodeHpkeCiphertext],
  (newMember, encryptedGroupSecrets) => ({ newMember, encryptedGroupSecrets })
);
var welcomeEncoder = contramapBufferEncoders(
  [ciphersuiteEncoder, varLenTypeEncoder(encryptedGroupSecretsEncoder), varLenDataEncoder],
  (welcome) => [welcome.cipherSuite, welcome.secrets, welcome.encryptedGroupInfo]
);
var encodeWelcome = encode(welcomeEncoder);
var decodeWelcome = mapDecoders(
  [decodeCiphersuite, decodeVarLenType(decodeEncryptedGroupSecrets), decodeVarLenData],
  (cipherSuite, secrets, encryptedGroupInfo) => ({ cipherSuite, secrets, encryptedGroupInfo })
);
function welcomeNonce(welcomeSecret, cs) {
  return expandWithLabel(welcomeSecret, "nonce", new Uint8Array(), cs.hpke.nonceLength, cs.kdf);
}
function welcomeKey(welcomeSecret, cs) {
  return expandWithLabel(welcomeSecret, "key", new Uint8Array(), cs.hpke.keyLength, cs.kdf);
}
async function encryptGroupInfo(groupInfo, welcomeSecret, cs) {
  const key = await welcomeKey(welcomeSecret, cs);
  let nonce;
  try {
    nonce = await welcomeNonce(welcomeSecret, cs);
    return await cs.hpke.encryptAead(key, nonce, void 0, encode(groupInfoEncoder)(groupInfo));
  } finally {
    zeroOutUint8Array(key);
    if (nonce !== void 0) zeroOutUint8Array(nonce);
  }
}
async function decryptGroupInfo(w, joinerSecret, pskSecret, cs) {
  const welcomeSecret = await extractWelcomeSecret(joinerSecret, pskSecret, cs.kdf);
  let key;
  let nonce;
  try {
    key = await welcomeKey(welcomeSecret, cs);
    nonce = await welcomeNonce(welcomeSecret, cs);
    const decrypted = await cs.hpke.decryptAead(key, nonce, void 0, w.encryptedGroupInfo);
    return decodeExact(decodeGroupInfo, decrypted);
  } finally {
    zeroOutUint8Array(welcomeSecret);
    if (key !== void 0) zeroOutUint8Array(key);
    if (nonce !== void 0) zeroOutUint8Array(nonce);
  }
}
async function encryptGroupSecrets(initKey, encryptedGroupInfo, groupSecrets, hpke) {
  const plaintext = encode(groupSecretsEncoder)(groupSecrets);
  try {
    return await encryptWithLabel(initKey, "Welcome", encryptedGroupInfo, plaintext, hpke);
  } finally {
    zeroOutUint8Array(plaintext);
  }
}
async function decryptGroupSecrets(initPrivateKey, keyPackageRef, welcome, hpke) {
  const secret = welcome.secrets.find((s) => constantTimeEqual(s.newMember, keyPackageRef));
  if (secret === void 0) throw new ValidationError("No matching secret found");
  const decrypted = await decryptWithLabel(
    initPrivateKey,
    "Welcome",
    welcome.encryptedGroupInfo,
    secret.encryptedGroupSecrets.kemOutput,
    secret.encryptedGroupSecrets.ciphertext,
    hpke
  );
  let decoded;
  try {
    decoded = decodeExact(decodeGroupSecrets, decrypted);
    return decoded;
  } finally {
    if (decoded === void 0) zeroOutUint8Array(decrypted);
  }
}

// ts-mls/src/privateKeyPath.ts
var privateKeyPathEncoder = contramapBufferEncoders(
  [uint32Encoder, numberRecordEncoder(uint32Encoder, varLenDataEncoder)],
  (pkp) => [pkp.leafIndex, pkp.privateKeys]
);
var decodePrivateKeyPath = mapDecoders(
  [decodeUint32, decodeNumberRecord(decodeUint32, decodeVarLenData)],
  (leafIndex, privateKeys) => ({
    leafIndex,
    privateKeys
  })
);
function mergePrivateKeyPaths(a, b) {
  return { ...a, privateKeys: { ...a.privateKeys, ...b.privateKeys } };
}
function updateLeafKey(path, newKey) {
  return { ...path, privateKeys: { ...path.privateKeys, [leafToNodeIndex(toLeafIndex(path.leafIndex))]: newKey } };
}
async function toPrivateKeyPath(pathSecrets, leafIndex, cs, welcomeTree) {
  const privateKeys = {};
  try {
    for (const [nodeIndex, pathSecret] of Object.entries(pathSecrets)) {
      const { privateKey, publicKey } = await deriveNodeKeyPair(pathSecret, cs);
      try {
        if (welcomeTree !== void 0) {
          const node = welcomeTree[Number(nodeIndex)];
          if (node?.nodeType !== "parent" || !constantTimeEqual(await cs.hpke.exportPublicKey(publicKey), node.parent.hpkePublicKey)) {
            throw new CryptoVerificationError("Welcome path key does not match the ratchet tree");
          }
        }
        privateKeys[Number(nodeIndex)] = await cs.hpke.exportPrivateKey(privateKey);
      } finally {
        cs.hpke.destroyPrivateKey?.(privateKey);
      }
    }
    return { leafIndex, privateKeys };
  } catch (error) {
    for (const key of Object.values(privateKeys)) zeroOutUint8Array(key);
    throw error;
  }
}

// ts-mls/src/unappliedProposals.ts
var proposalWithSenderEncoder = contramapBufferEncoders(
  [proposalEncoder, optionalEncoder(uint32Encoder)],
  (pws) => [pws.proposal, pws.senderLeafIndex]
);
var decodeProposalWithSender = mapDecoders(
  [decodeProposal, decodeOptional(decodeUint32)],
  (proposal, senderLeafIndex) => ({
    proposal,
    senderLeafIndex
  })
);
var unappliedProposalsEncoder = base64RecordEncoder(proposalWithSenderEncoder);
var decodeUnappliedProposals = decodeBase64Record(decodeProposalWithSender);

// ts-mls/src/pskIndex.ts
var emptyPskIndex = {
  findPsk(_preSharedKeyId) {
    return void 0;
  }
};
async function accumulatePskSecret(groupedPsk, pskSearch, cs, zeroes) {
  return groupedPsk.reduce(
    async (acc, cur, index) => {
      const [previousSecret, ids] = await acc;
      const psk = pskSearch.findPsk(cur);
      if (psk === void 0) throw new ValidationError("Could not find pskId referenced in proposal");
      const pskSecret = await updatePskSecret(previousSecret, cur, psk, index, groupedPsk.length, cs);
      return [pskSecret, [...ids, cur]];
    },
    Promise.resolve([zeroes, []])
  );
}

// ts-mls/src/util/addToMap.ts
function addToMap(map, k, v) {
  const copy = new Map(map);
  copy.set(k, v);
  return copy;
}

// ts-mls/src/requiredCapabilities.ts
var requiredCapabilitiesEncoder = contramapBufferEncoders(
  [varLenTypeEncoder(uint16Encoder), varLenTypeEncoder(uint16Encoder), varLenTypeEncoder(credentialTypeEncoder)],
  (rc) => [rc.extensionTypes, rc.proposalTypes, rc.credentialTypes]
);
var encodeRequiredCapabilities = encode(requiredCapabilitiesEncoder);
var decodeRequiredCapabilities = mapDecoders(
  [decodeVarLenType(decodeUint16), decodeVarLenType(decodeUint16), decodeVarLenType(decodeCredentialType)],
  (extensionTypes, proposalTypes, credentialTypes2) => ({ extensionTypes, proposalTypes, credentialTypes: credentialTypes2 })
);

// ts-mls/src/authenticationService.ts
var defaultAuthenticationService = {
  async validateCredential(_credential, _signaturePublicKey) {
    return true;
  }
};

// ts-mls/src/keyPackageEqualityConfig.ts
var defaultKeyPackageEqualityConfig = {
  compareKeyPackages(a, b) {
    return constantTimeEqual(a.leafNode.signaturePublicKey, b.leafNode.signaturePublicKey);
  },
  compareKeyPackageToLeafNode(a, b) {
    return constantTimeEqual(a.leafNode.signaturePublicKey, b.signaturePublicKey);
  }
};

// ts-mls/src/keyRetentionConfig.ts
var defaultKeyRetentionConfig = {
  retainKeysForGenerations: 10,
  retainKeysForEpochs: 4,
  maximumForwardRatchetSteps: 200
};

// ts-mls/src/lifetimeConfig.ts
var defaultLifetimeConfig = {
  maximumTotalLifetime: 2628000n,
  // 1 month
  validateLifetimeOnReceive: false
};

// ts-mls/src/paddingConfig.ts
var defaultPaddingConfig = { kind: "padUntilLength", padUntilLength: 256 };
function byteLengthToPad(encodedLength, config) {
  if (config.kind === "alwaysPad") return config.paddingLength;
  else return encodedLength >= config.padUntilLength ? 0 : config.padUntilLength - encodedLength;
}

// ts-mls/src/clientConfig.ts
var defaultClientConfig = {
  keyRetentionConfig: defaultKeyRetentionConfig,
  lifetimeConfig: defaultLifetimeConfig,
  keyPackageEqualityConfig: defaultKeyPackageEqualityConfig,
  paddingConfig: defaultPaddingConfig,
  authService: defaultAuthenticationService
};

// ts-mls/src/externalSender.ts
var externalSenderEncoder = contramapBufferEncoders(
  [varLenDataEncoder, credentialEncoder],
  (e) => [e.signaturePublicKey, e.credential]
);
var encodeExternalSender = encode(externalSenderEncoder);
var decodeExternalSender = mapDecoders(
  [decodeVarLenData, decodeCredential],
  (signaturePublicKey, credential) => ({ signaturePublicKey, credential })
);

// ts-mls/src/codec/string.ts
var stringEncoder = contramapBufferEncoder(
  varLenDataEncoder,
  (s) => new TextEncoder().encode(s)
);
var encodeString = encode(stringEncoder);
var decodeString = mapDecoder(decodeVarLenData, (u) => new TextDecoder().decode(u));

// ts-mls/src/groupActiveState.ts
var activeEncoder = contramapBufferEncoder(stringEncoder, () => "active");
var suspendedPendingReinitEncoder = contramapBufferEncoders([stringEncoder, reinitEncoder], (s) => ["suspendedPendingReinit", s.reinit]);
var removedFromGroupEncoder = contramapBufferEncoder(
  stringEncoder,
  () => "removedFromGroup"
);
var groupActiveStateEncoder = (state) => {
  switch (state.kind) {
    case "active":
      return activeEncoder(state);
    case "suspendedPendingReinit":
      return suspendedPendingReinitEncoder(state);
    case "removedFromGroup":
      return removedFromGroupEncoder(state);
  }
};
var decodeGroupActiveState = flatMapDecoder(
  decodeString,
  (kind) => {
    switch (kind) {
      case "active":
        return succeedDecoder({ kind: "active" });
      case "suspendedPendingReinit":
        return mapDecoder(decodeReinit, (reinit) => ({ kind: "suspendedPendingReinit", reinit }));
      case "removedFromGroup":
        return succeedDecoder({ kind: "removedFromGroup" });
      default:
        return failDecoder();
    }
  }
);

// ts-mls/src/epochReceiverData.ts
var epochReceiverDataEncoder = contramapBufferEncoders(
  [varLenDataEncoder, secretTreeEncoder, ratchetTreeEncoder, varLenDataEncoder, groupContextEncoder],
  (erd) => [erd.resumptionPsk, erd.secretTree, erd.ratchetTree, erd.senderDataSecret, erd.groupContext]
);
var decodeEpochReceiverData = mapDecoders(
  [decodeVarLenData, decodeSecretTree, decodeRatchetTree, decodeVarLenData, decodeGroupContext],
  (resumptionPsk, secretTree, ratchetTree, senderDataSecret, groupContext) => ({
    resumptionPsk,
    secretTree,
    ratchetTree,
    senderDataSecret,
    groupContext
  })
);

// ts-mls/src/clientState.ts
var groupStateEncoder = contramapBufferEncoders(
  [
    groupContextEncoder,
    keyScheduleEncoder,
    secretTreeEncoder,
    ratchetTreeEncoder,
    privateKeyPathEncoder,
    varLenDataEncoder,
    unappliedProposalsEncoder,
    varLenDataEncoder,
    bigintMapEncoder(epochReceiverDataEncoder),
    groupActiveStateEncoder
  ],
  (state) => [
    state.groupContext,
    state.keySchedule,
    state.secretTree,
    state.ratchetTree,
    state.privatePath,
    state.signaturePrivateKey,
    state.unappliedProposals,
    state.confirmationTag,
    state.historicalReceiverData,
    state.groupActiveState
  ]
);
var encodeGroupState = encode(groupStateEncoder);
var decodeGroupState = mapDecoders(
  [
    decodeGroupContext,
    decodeKeySchedule,
    decodeSecretTree,
    decodeRatchetTree,
    decodePrivateKeyPath,
    decodeVarLenData,
    decodeUnappliedProposals,
    decodeVarLenData,
    decodeBigintMap(decodeEpochReceiverData),
    decodeGroupActiveState
  ],
  (groupContext, keySchedule, secretTree, ratchetTree, privatePath, signaturePrivateKey, unappliedProposals, confirmationTag, historicalReceiverData, groupActiveState) => ({
    groupContext,
    keySchedule,
    secretTree,
    ratchetTree,
    privatePath,
    signaturePrivateKey,
    unappliedProposals,
    confirmationTag,
    historicalReceiverData,
    groupActiveState
  })
);
var groupStateEncoderWithoutTree = contramapBufferEncoders(
  [
    groupContextEncoder,
    keyScheduleEncoder,
    secretTreeEncoder,
    privateKeyPathEncoder,
    varLenDataEncoder,
    unappliedProposalsEncoder,
    varLenDataEncoder,
    bigintMapEncoder(epochReceiverDataEncoder),
    groupActiveStateEncoder
  ],
  (state) => [
    state.groupContext,
    state.keySchedule,
    state.secretTree,
    state.privatePath,
    state.signaturePrivateKey,
    state.unappliedProposals,
    state.confirmationTag,
    state.historicalReceiverData,
    state.groupActiveState
  ]
);
var encodeGroupStateWithoutTree = encode(groupStateEncoderWithoutTree);
function checkCanSendApplicationMessages(state) {
  if (Object.keys(state.unappliedProposals).length !== 0)
    throw new UsageError("Cannot send application message with unapplied proposals");
  checkCanSendHandshakeMessages(state);
}
function checkCanSendHandshakeMessages(state) {
  if (state.groupActiveState.kind === "suspendedPendingReinit")
    throw new UsageError("Cannot send messages while Group is suspended pending reinit");
  else if (state.groupActiveState.kind === "removedFromGroup")
    throw new UsageError("Cannot send messages after being removed from group");
}
var emptyProposals = {
  add: [],
  update: [],
  remove: [],
  psk: [],
  reinit: [],
  external_init: [],
  group_context_extensions: []
};
function flattenExtensions(groupContextExtensions) {
  return groupContextExtensions.reduce((acc, { proposal }) => {
    return [...acc, ...proposal.groupContextExtensions.extensions];
  }, []);
}
async function validateProposals(p, committerLeafIndex, groupContext, config, authService, tree) {
  const containsUpdateByCommitter = p.update.some(
    (o) => o.senderLeafIndex !== void 0 && o.senderLeafIndex === committerLeafIndex
  );
  if (containsUpdateByCommitter)
    return new ValidationError("Commit cannot contain an update proposal sent by committer");
  const containsRemoveOfCommitter = p.remove.some((o) => o.proposal.remove.removed === committerLeafIndex);
  if (containsRemoveOfCommitter)
    return new ValidationError("Commit cannot contain a remove proposal removing committer");
  const multipleUpdateRemoveForSameLeaf = p.update.some(
    ({ senderLeafIndex: a }, indexA) => p.update.some(({ senderLeafIndex: b }, indexB) => a === b && indexA !== indexB) || p.remove.some((r) => r.proposal.remove.removed === a)
  ) || p.remove.some(
    (a, indexA) => p.remove.some((b, indexB) => b.proposal.remove.removed === a.proposal.remove.removed && indexA !== indexB) || p.update.some(({ senderLeafIndex }) => a.proposal.remove.removed === senderLeafIndex)
  );
  if (multipleUpdateRemoveForSameLeaf)
    return new ValidationError(
      "Commit cannot contain multiple update and/or remove proposals that apply to the same leaf"
    );
  const multipleAddsContainSameKeypackage = p.add.some(
    ({ proposal: a }, indexA) => p.add.some(
      ({ proposal: b }, indexB) => config.compareKeyPackages(a.add.keyPackage, b.add.keyPackage) && indexA !== indexB
    )
  );
  if (multipleAddsContainSameKeypackage)
    return new ValidationError(
      "Commit cannot contain multiple Add proposals that contain KeyPackages that represent the same client"
    );
  const addsContainExistingKeypackage = p.add.some(
    ({ proposal }) => tree.some(
      (node, nodeIndex) => node !== void 0 && node.nodeType === "leaf" && config.compareKeyPackageToLeafNode(proposal.add.keyPackage, node.leaf) && p.remove.every((r) => r.proposal.remove.removed !== nodeToLeafIndex(toNodeIndex(nodeIndex)))
    )
  );
  if (addsContainExistingKeypackage)
    return new ValidationError("Commit cannot contain an Add proposal for someone already in the group");
  const everyLeafSupportsGroupExtensions = p.add.every(
    ({ proposal }) => extensionsSupportedByCapabilities(groupContext.extensions, proposal.add.keyPackage.leafNode.capabilities)
  );
  if (!everyLeafSupportsGroupExtensions)
    return new ValidationError("Added leaf node that doesn't support extension in GroupContext");
  const multiplePskWithSamePskId = p.psk.some(
    (a, indexA) => p.psk.some(
      (b, indexB) => constantTimeEqual(
        encode(pskIdEncoder)(a.proposal.psk.preSharedKeyId),
        encode(pskIdEncoder)(b.proposal.psk.preSharedKeyId)
      ) && indexA !== indexB
    )
  );
  if (multiplePskWithSamePskId)
    return new ValidationError("Commit cannot contain PreSharedKey proposals that reference the same PreSharedKeyID");
  const multipleGroupContextExtensions = p.group_context_extensions.length > 1;
  if (multipleGroupContextExtensions)
    return new ValidationError("Commit cannot contain multiple GroupContextExtensions proposals");
  const allExtensions = flattenExtensions(p.group_context_extensions);
  const requiredCapabilities = allExtensions.find((e) => e.extensionType === "required_capabilities");
  if (requiredCapabilities !== void 0) {
    const caps = decodeRequiredCapabilities(requiredCapabilities.extensionData, 0);
    if (caps === void 0) return new CodecError("Could not decode required_capabilities");
    const everyLeafSupportsCapabilities = tree.filter((n) => n !== void 0 && n.nodeType === "leaf").every((l) => capabiltiesAreSupported(caps[0], l.leaf.capabilities));
    if (!everyLeafSupportsCapabilities) return new ValidationError("Not all members support required capabilities");
    const allAdditionsSupportCapabilities = p.add.every(
      (a) => capabiltiesAreSupported(caps[0], a.proposal.add.keyPackage.leafNode.capabilities)
    );
    if (!allAdditionsSupportCapabilities)
      return new ValidationError("Commit contains add proposals of member without required capabilities");
  }
  return await validateExternalSenders(allExtensions, authService);
}
async function validateExternalSenders(extensions, authService) {
  const externalSenders = extensions.filter((e) => e.extensionType === "external_senders");
  for (const externalSender of externalSenders) {
    const decoded = decodeExternalSender(externalSender.extensionData, 0);
    if (decoded === void 0) return new CodecError("Could not decode external_senders");
    const validCredential = await authService.validateCredential(decoded[0].credential, decoded[0].signaturePublicKey);
    if (!validCredential) return new ValidationError("Could not validate external credential");
  }
}
function capabiltiesAreSupported(caps, cs) {
  return caps.credentialTypes.every((c) => cs.credentials.includes(c)) && caps.extensionTypes.every((e) => cs.extensions.includes(e)) && caps.proposalTypes.every((p) => cs.proposals.includes(p));
}
async function validateRatchetTree(tree, groupContext, config, authService, treeHash2, cs) {
  const hpkeKeys = /* @__PURE__ */ new Set();
  const signatureKeys = /* @__PURE__ */ new Set();
  const credentialTypes2 = /* @__PURE__ */ new Set();
  for (const [i, n] of tree.entries()) {
    const nodeIndex = toNodeIndex(i);
    if (n?.nodeType === "leaf") {
      if (!isLeaf(nodeIndex)) return new ValidationError("Received Ratchet Tree is not structurally sound");
      const hpkeKey = bytesToBase64(n.leaf.hpkePublicKey);
      if (hpkeKeys.has(hpkeKey)) return new ValidationError("hpke keys not unique");
      else hpkeKeys.add(hpkeKey);
      const signatureKey = bytesToBase64(n.leaf.signaturePublicKey);
      if (signatureKeys.has(signatureKey)) return new ValidationError("signature keys not unique");
      else signatureKeys.add(signatureKey);
      credentialTypes2.add(n.leaf.credential.credentialType);
      const err = n.leaf.leafNodeSource === "key_package" ? await validateLeafNodeKeyPackage(n.leaf, groupContext, false, config, authService, cs.signature) : await validateLeafNodeUpdateOrCommit(
        n.leaf,
        nodeToLeafIndex(nodeIndex),
        groupContext,
        authService,
        cs.signature
      );
      if (err !== void 0) return err;
    } else if (n?.nodeType === "parent") {
      if (isLeaf(nodeIndex)) return new ValidationError("Received Ratchet Tree is not structurally sound");
      const hpkeKey = bytesToBase64(n.parent.hpkePublicKey);
      if (hpkeKeys.has(hpkeKey)) return new ValidationError("hpke keys not unique");
      else hpkeKeys.add(hpkeKey);
      const err = validateUnmergedLeaves(tree, nodeIndex, n.parent.unmergedLeaves);
      if (err !== void 0) return err;
    }
  }
  for (const n of tree) {
    if (n?.nodeType === "leaf") {
      for (const credentialType of credentialTypes2) {
        if (!n.leaf.capabilities.credentials.includes(credentialType))
          return new ValidationError("LeafNode has credential that is not supported by member of the group");
      }
    }
  }
  const parentHashesVerified = await verifyParentHashes(tree, cs.hash);
  if (!parentHashesVerified) return new CryptoVerificationError("Unable to verify parent hash");
  if (!constantTimeEqual(treeHash2, await treeHashRoot(tree, cs.hash)))
    return new ValidationError("Unable to verify tree hash");
}
function validateUnmergedLeaves(tree, parentIndex, unmergedLeaves) {
  let previous = -1;
  for (const unmergedLeaf of unmergedLeaves) {
    if (unmergedLeaf <= previous) return new ValidationError("Unmerged leaves must be strictly increasing");
    const err = validateUnmergedLeaf(tree, parentIndex, unmergedLeaf);
    if (err !== void 0) return err;
    previous = unmergedLeaf;
  }
}
function validateUnmergedLeaf(tree, parentIndex, unmergedLeaf) {
  const leafIndex = leafToNodeIndex(toLeafIndex(unmergedLeaf));
  const invalidLeaf = "Unmerged leaf did not represent a non-blank descendant leaf node";
  if (tree[leafIndex]?.nodeType !== "leaf") return new ValidationError(invalidLeaf);
  const path = directPath(leafIndex, leafWidth(tree.length));
  const parentPosition = path.indexOf(parentIndex);
  if (parentPosition === -1) return new ValidationError(invalidLeaf);
  for (const intermediate of path.slice(0, parentPosition)) {
    const node = tree[intermediate];
    if (node === void 0) continue;
    if (node.nodeType !== "parent") return new InternalError("Expected parent node");
    if (!node.parent.unmergedLeaves.includes(unmergedLeaf))
      return new ValidationError("Non-blank intermediate node must list the unmerged leaf");
  }
}
async function validateLeafNodeUpdateOrCommit(leafNode, leafIndex, groupContext, authService, s) {
  const signatureValid = await verifyLeafNodeSignature(leafNode, groupContext.groupId, leafIndex, s);
  if (!signatureValid) return new CryptoVerificationError("Could not verify leaf node signature");
  const commonError = await validateLeafNodeCommon(leafNode, groupContext, authService);
  if (commonError !== void 0) return commonError;
}
function throwIfDefined(err) {
  if (err !== void 0) throw err;
}
async function validateLeafNodeCommon(leafNode, groupContext, authService) {
  const credentialValid = await authService.validateCredential(leafNode.credential, leafNode.signaturePublicKey);
  if (!credentialValid) return new ValidationError("Could not validate credential");
  const requiredCapabilities = groupContext.extensions.find((e) => e.extensionType === "required_capabilities");
  if (requiredCapabilities !== void 0) {
    const caps = decodeRequiredCapabilities(requiredCapabilities.extensionData, 0);
    if (caps === void 0) return new CodecError("Could not decode required_capabilities");
    const leafSupportsCapabilities = capabiltiesAreSupported(caps[0], leafNode.capabilities);
    if (!leafSupportsCapabilities) return new ValidationError("LeafNode does not support required capabilities");
  }
  const extensionsSupported = extensionsSupportedByCapabilities(leafNode.extensions, leafNode.capabilities);
  if (!extensionsSupported) return new ValidationError("LeafNode contains extension not listed in capabilities");
}
async function validateLeafNodeKeyPackage(leafNode, groupContext, sentByClient, config, authService, s) {
  const signatureValid = await verifyLeafNodeSignatureKeyPackage(leafNode, s);
  if (!signatureValid) return new CryptoVerificationError("Could not verify leaf node signature");
  if (sentByClient || config.validateLifetimeOnReceive) {
    if (leafNode.leafNodeSource === "key_package") {
      const currentTime = BigInt(Math.floor((config.now?.() ?? Date.now()) / 1e3));
      if (leafNode.lifetime.notBefore > currentTime || leafNode.lifetime.notAfter < currentTime)
        return new ValidationError("Current time not within Lifetime");
    }
  }
  const commonError = await validateLeafNodeCommon(leafNode, groupContext, authService);
  if (commonError !== void 0) return commonError;
}
async function validateLeafNodeCredentialAndKeyUniqueness(tree, leafNode, existingLeafIndex) {
  const hpkeKeys = /* @__PURE__ */ new Set();
  const signatureKeys = /* @__PURE__ */ new Set();
  for (const [nodeIndex, node] of tree.entries()) {
    if (node?.nodeType === "leaf") {
      if (!node.leaf.capabilities.credentials.includes(leafNode.credential.credentialType)) {
        return new ValidationError("LeafNode has credential that is not supported by member of the group");
      }
      const hpkeKey = bytesToBase64(node.leaf.hpkePublicKey);
      if (hpkeKeys.has(hpkeKey)) return new ValidationError("hpke keys not unique");
      else hpkeKeys.add(hpkeKey);
      const signatureKey = bytesToBase64(node.leaf.signaturePublicKey);
      if (signatureKeys.has(signatureKey) && existingLeafIndex !== nodeToLeafIndex(toNodeIndex(nodeIndex)))
        return new ValidationError("signature keys not unique");
      else signatureKeys.add(signatureKey);
    } else if (node?.nodeType === "parent") {
      const hpkeKey = bytesToBase64(node.parent.hpkePublicKey);
      if (hpkeKeys.has(hpkeKey)) return new ValidationError("hpke keys not unique");
      else hpkeKeys.add(hpkeKey);
    }
  }
}
async function validateKeyPackage(kp, groupContext, tree, sentByClient, config, authService, s) {
  if (kp.cipherSuite !== groupContext.cipherSuite) return new ValidationError("Invalid CipherSuite");
  if (kp.version !== groupContext.version) return new ValidationError("Invalid mls version");
  const leafNodeConsistentWithTree = await validateLeafNodeCredentialAndKeyUniqueness(tree, kp.leafNode);
  if (leafNodeConsistentWithTree !== void 0) return leafNodeConsistentWithTree;
  const leafNodeError = await validateLeafNodeKeyPackage(
    kp.leafNode,
    groupContext,
    sentByClient,
    config,
    authService,
    s
  );
  if (leafNodeError !== void 0) return leafNodeError;
  const signatureValid = await verifyKeyPackage(kp, s);
  if (!signatureValid) return new CryptoVerificationError("Invalid keypackage signature");
  if (constantTimeEqual(kp.initKey, kp.leafNode.hpkePublicKey))
    return new ValidationError("Cannot have identicial init and encryption keys");
}
function validateReinit(allProposals, reinit, gc) {
  if (allProposals.length !== 1) return new ValidationError("Reinit proposal needs to be commited by itself");
  if (protocolVersions[reinit.version] < protocolVersions[gc.version])
    return new ValidationError("A ReInit proposal cannot use a version less than the version for the current group");
}
function validateExternalInit(grouped) {
  if (grouped.external_init.length > 1)
    return new ValidationError("Cannot contain more than one external_init proposal");
  if (grouped.remove.length > 1) return new ValidationError("Cannot contain more than one remove proposal");
  if (grouped.add.length > 0 || grouped.group_context_extensions.length > 0 || grouped.reinit.length > 0 || grouped.update.length > 0)
    return new ValidationError("Invalid proposals");
}
function validateRemove(remove, tree) {
  if (tree[leafToNodeIndex(toLeafIndex(remove.removed))] === void 0)
    return new ValidationError("Tried to remove empty leaf node");
}
async function applyProposals(state, proposals, committerLeafIndex, pskSearch, sentByClient, cs) {
  const allProposals = proposals.reduce((acc, cur) => {
    if (cur.proposalOrRefType === "proposal")
      return [...acc, { proposal: cur.proposal, senderLeafIndex: committerLeafIndex }];
    const p = state.unappliedProposals[bytesToBase64(cur.reference)];
    if (p === void 0) throw new ValidationError("Could not find proposal with supplied reference");
    return [...acc, p];
  }, []);
  const grouped = allProposals.reduce((acc, cur) => {
    if (typeof cur.proposal.proposalType === "number") return acc;
    const proposal = acc[cur.proposal.proposalType] ?? [];
    return { ...acc, [cur.proposal.proposalType]: [...proposal, cur] };
  }, emptyProposals);
  const zeroes = new Uint8Array(cs.kdf.size);
  const isExternalInit = grouped.external_init.length > 0;
  if (!isExternalInit) {
    if (grouped.reinit.length > 0) {
      const reinit = grouped.reinit.at(0).proposal.reinit;
      throwIfDefined(validateReinit(allProposals, reinit, state.groupContext));
      return {
        tree: state.ratchetTree,
        pskSecret: zeroes,
        pskIds: [],
        needsUpdatePath: false,
        additionalResult: {
          kind: "reinit",
          reinit
        },
        selfRemoved: false,
        allProposals
      };
    }
    throwIfDefined(
      await validateProposals(
        grouped,
        committerLeafIndex,
        state.groupContext,
        state.clientConfig.keyPackageEqualityConfig,
        state.clientConfig.authService,
        state.ratchetTree
      )
    );
    const newExtensions = flattenExtensions(grouped.group_context_extensions);
    const [mutatedTree, addedLeafNodes] = await applyTreeMutations(
      state.ratchetTree,
      grouped,
      state.groupContext,
      sentByClient,
      state.clientConfig.authService,
      state.clientConfig.lifetimeConfig,
      cs.signature
    );
    const [updatedPskSecret, pskIds] = await accumulatePskSecret(
      grouped.psk.map((p) => p.proposal.psk.preSharedKeyId),
      pskSearch,
      cs,
      zeroes
    );
    const selfRemoved = mutatedTree[leafToNodeIndex(toLeafIndex(state.privatePath.leafIndex))] === void 0;
    const needsUpdatePath = allProposals.length === 0 || Object.values(grouped.update).length > 0 || Object.values(grouped.remove).length > 0;
    return {
      tree: mutatedTree,
      pskSecret: updatedPskSecret,
      additionalResult: {
        kind: "memberCommit",
        addedLeafNodes,
        extensions: newExtensions
      },
      pskIds,
      needsUpdatePath,
      selfRemoved,
      allProposals
    };
  } else {
    throwIfDefined(validateExternalInit(grouped));
    const treeAfterRemove = grouped.remove.reduce((acc, { proposal }) => {
      return removeLeafNode(acc, toLeafIndex(proposal.remove.removed));
    }, state.ratchetTree);
    const zeroes2 = new Uint8Array(cs.kdf.size);
    const [updatedPskSecret, pskIds] = await accumulatePskSecret(
      grouped.psk.map((p) => p.proposal.psk.preSharedKeyId),
      pskSearch,
      cs,
      zeroes2
    );
    const initProposal = grouped.external_init.at(0);
    const externalKeyPair = await cs.hpke.deriveKeyPair(state.keySchedule.externalSecret);
    let externalInitSecret;
    try {
      externalInitSecret = await importSecret(externalKeyPair.privateKey, initProposal.proposal.externalInit.kemOutput, cs);
    } finally {
      cs.hpke.destroyPrivateKey?.(externalKeyPair.privateKey);
    }
    return {
      needsUpdatePath: true,
      tree: treeAfterRemove,
      pskSecret: updatedPskSecret,
      pskIds,
      additionalResult: {
        kind: "externalCommit",
        externalInitSecret,
        newMemberLeafIndex: nodeToLeafIndex(findBlankLeafNodeIndexOrExtend(treeAfterRemove))
      },
      selfRemoved: false,
      allProposals
    };
  }
}
function makePskIndex(state, externalPsks) {
  return {
    findPsk(preSharedKeyId) {
      if (preSharedKeyId.psktype === "external") {
        return externalPsks[bytesToBase64(preSharedKeyId.pskId)];
      }
      if (state !== void 0 && constantTimeEqual(preSharedKeyId.pskGroupId, state.groupContext.groupId)) {
        if (preSharedKeyId.pskEpoch === state.groupContext.epoch) return state.keySchedule.resumptionPsk;
        else return state.historicalReceiverData.get(preSharedKeyId.pskEpoch)?.resumptionPsk;
      }
    }
  };
}
async function nextEpochContext(groupContext, wireformat, content, signature, updatedTreeHash, confirmationTag, h) {
  const interimTranscriptHash = await createInterimHash(groupContext.confirmedTranscriptHash, confirmationTag, h);
  const newConfirmedHash = await createConfirmedHash(interimTranscriptHash, { wireformat, content, signature }, h);
  return {
    ...groupContext,
    epoch: groupContext.epoch + 1n,
    treeHash: updatedTreeHash,
    confirmedTranscriptHash: newConfirmedHash
  };
}
async function joinGroupWithExtensions(welcome, keyPackage, privateKeys, pskSearch, cs, ratchetTree, resumingFromState, clientConfig = defaultClientConfig) {
  const keyPackageRef = await makeKeyPackageRef(keyPackage, cs.hash);
  const initPrivateKey = new Uint8Array(privateKeys.initPrivateKey);
  let privKey;
  let groupSecrets;
  try {
    privKey = await cs.hpke.importPrivateKey(initPrivateKey);
    groupSecrets = await decryptGroupSecrets(privKey, keyPackageRef, welcome, cs.hpke);
  } finally {
    zeroOutUint8Array(initPrivateKey);
    if (privKey !== void 0) cs.hpke.destroyPrivateKey?.(privKey);
  }
  if (groupSecrets === void 0) throw new CodecError("Could not decode group secrets");
  const zeroes = new Uint8Array(cs.kdf.size);
  let pskSecret;
  let receivedPath;
  let pendingSchedule;
  let transferred = false;
  try {
    const [accumulatedPsk, pskIds] = await accumulatePskSecret(groupSecrets.psks, pskSearch, cs, zeroes);
    pskSecret = accumulatedPsk;
    const gi = await decryptGroupInfo(welcome, groupSecrets.joinerSecret, pskSecret, cs);
    if (gi === void 0) throw new CodecError("Could not decode group info");
    const resumptionPsk = pskIds.find((id2) => id2.psktype === "resumption");
    if (resumptionPsk !== void 0) {
      if (resumingFromState === void 0) throw new ValidationError("No prior state passed for resumption");
      if (resumptionPsk.pskEpoch !== resumingFromState.groupContext.epoch) throw new ValidationError("Epoch mismatch");
      if (!constantTimeEqual(resumptionPsk.pskGroupId, resumingFromState.groupContext.groupId))
        throw new ValidationError("old groupId mismatch");
      if (gi.groupContext.epoch !== 1n) throw new ValidationError("Resumption must be started at epoch 1");
      if (resumptionPsk.usage === "reinit") {
        if (resumingFromState.groupActiveState.kind !== "suspendedPendingReinit")
          throw new ValidationError("Found reinit psk but no old suspended clientState");
        if (!constantTimeEqual(resumingFromState.groupActiveState.reinit.groupId, gi.groupContext.groupId))
          throw new ValidationError("new groupId mismatch");
        if (resumingFromState.groupActiveState.reinit.version !== gi.groupContext.version)
          throw new ValidationError("Version mismatch");
        if (resumingFromState.groupActiveState.reinit.cipherSuite !== gi.groupContext.cipherSuite)
          throw new ValidationError("Ciphersuite mismatch");
        if (!extensionsEqual(resumingFromState.groupActiveState.reinit.extensions, gi.groupContext.extensions))
          throw new ValidationError("Extensions mismatch");
      }
    }
    const allExtensionsSupported = extensionsSupportedByCapabilities(
      gi.groupContext.extensions,
      keyPackage.leafNode.capabilities
    );
    if (!allExtensionsSupported) throw new UsageError("client does not support every extension in the GroupContext");
    const tree = ratchetTreeFromExtension(gi) ?? ratchetTree;
    if (tree === void 0) throw new UsageError("No RatchetTree passed and no ratchet_tree extension");
    const signerNode = tree[leafToNodeIndex(toLeafIndex(gi.signer))];
    if (signerNode === void 0) {
      throw new ValidationError("Could not find signer leafNode");
    }
    if (signerNode.nodeType === "parent") throw new ValidationError("Expected non blank leaf node");
    const credentialVerified = await clientConfig.authService.validateCredential(
      signerNode.leaf.credential,
      signerNode.leaf.signaturePublicKey
    );
    if (!credentialVerified) throw new ValidationError("Could not validate credential");
    const groupInfoSignatureVerified = await verifyGroupInfoSignature(
      gi,
      signerNode.leaf.signaturePublicKey,
      cs.signature
    );
    if (!groupInfoSignatureVerified) throw new CryptoVerificationError("Could not verify groupInfo signature");
    if (gi.groupContext.cipherSuite !== keyPackage.cipherSuite)
      throw new ValidationError("cipher suite in the GroupInfo does not match the cipher_suite in the KeyPackage");
    throwIfDefined(
      await validateRatchetTree(
        tree,
        gi.groupContext,
        clientConfig.lifetimeConfig,
        clientConfig.authService,
        gi.groupContext.treeHash,
        cs
      )
    );
    const newLeaf = findLeafIndex(tree, keyPackage.leafNode);
    if (newLeaf === void 0) throw new ValidationError("Could not find own leaf when processing welcome");
    const privateKeyPath = {
      leafIndex: newLeaf,
      privateKeys: { [leafToNodeIndex(newLeaf)]: privateKeys.hpkePrivateKey }
    };
    const ancestorNodeIndex = firstCommonAncestor(tree, newLeaf, toLeafIndex(gi.signer));
    if (groupSecrets.pathSecret !== void 0) {
      const path = await pathToRoot(tree, ancestorNodeIndex, groupSecrets.pathSecret, cs.kdf);
      try {
        receivedPath = await toPrivateKeyPath(path, newLeaf, cs, tree);
      } finally {
        wipeDerivedPathSecrets(path, groupSecrets.pathSecret);
      }
    }
    const updatedPkp = receivedPath === void 0 ? privateKeyPath : mergePrivateKeyPaths(receivedPath, privateKeyPath);
    pendingSchedule = await deriveKeySchedule(
      groupSecrets.joinerSecret,
      pskSecret,
      gi.groupContext,
      cs.kdf
    );
    const [keySchedule, encryptionSecret] = pendingSchedule;
    const confirmationTagVerified = await verifyGroupInfoConfirmationTag(gi, groupSecrets.joinerSecret, pskSecret, cs);
    if (!confirmationTagVerified) throw new CryptoVerificationError("Could not verify confirmation tag");
    const secretTree = await createSecretTree(leafWidth(tree.length), encryptionSecret, cs.kdf);
    transferred = true;
    return [
      {
        groupContext: gi.groupContext,
        ratchetTree: tree,
        privatePath: updatedPkp,
        signaturePrivateKey: privateKeys.signaturePrivateKey,
        confirmationTag: gi.confirmationTag,
        unappliedProposals: {},
        keySchedule,
        secretTree,
        historicalReceiverData: /* @__PURE__ */ new Map(),
        groupActiveState: { kind: "active" },
        clientConfig
      },
      gi.extensions,
      gi.signer
    ];
  } finally {
    zeroOutUint8Array(groupSecrets.joinerSecret);
    if (groupSecrets.pathSecret !== void 0) zeroOutUint8Array(groupSecrets.pathSecret);
    if (pskSecret !== void 0) zeroOutUint8Array(pskSecret);
    if (pendingSchedule !== void 0) zeroOutUint8Array(pendingSchedule[1]);
    if (!transferred) {
      if (receivedPath !== void 0) {
        for (const key of Object.values(receivedPath.privateKeys)) zeroOutUint8Array(key);
      }
      if (pendingSchedule !== void 0) {
        for (const secret of Object.values(pendingSchedule[0])) zeroOutUint8Array(secret);
      }
    }
  }
}
async function createGroup(groupId, keyPackage, privateKeyPackage, extensions, cs, clientConfig = defaultClientConfig) {
  const ratchetTree = [{ nodeType: "leaf", leaf: keyPackage.leafNode }];
  const privatePath = {
    leafIndex: 0,
    privateKeys: { [0]: privateKeyPackage.hpkePrivateKey }
  };
  const confirmedTranscriptHash = new Uint8Array();
  const groupContext = {
    version: "mls10",
    cipherSuite: cs.name,
    epoch: 0n,
    treeHash: await treeHashRoot(ratchetTree, cs.hash),
    groupId,
    extensions,
    confirmedTranscriptHash
  };
  throwIfDefined(await validateExternalSenders(extensions, clientConfig.authService));
  const epochSecret = cs.rng.randomBytes(cs.kdf.size);
  let encryptionSecret;
  let keySchedule;
  try {
    keySchedule = await initializeKeySchedule(epochSecret, cs.kdf);
    const confirmationTag = await createConfirmationTag(keySchedule.confirmationKey, confirmedTranscriptHash, cs.hash);
    encryptionSecret = await deriveSecret(epochSecret, "encryption", cs.kdf);
    const secretTree = await createSecretTree(1, encryptionSecret, cs.kdf);
    return {
      ratchetTree,
      keySchedule,
      secretTree,
      privatePath,
      signaturePrivateKey: privateKeyPackage.signaturePrivateKey,
      unappliedProposals: {},
      historicalReceiverData: /* @__PURE__ */ new Map(),
      groupContext,
      confirmationTag,
      groupActiveState: { kind: "active" },
      clientConfig
    };
  } catch (error) {
    if (keySchedule !== void 0) {
      for (const secret of Object.values(keySchedule)) zeroOutUint8Array(secret);
    }
    throw error;
  } finally {
    zeroOutUint8Array(epochSecret);
    if (encryptionSecret !== void 0) zeroOutUint8Array(encryptionSecret);
  }
}
function importSecret(privateKey, kemOutput, cs) {
  return cs.hpke.importSecret(
    privateKey,
    new TextEncoder().encode("MLS 1.0 external init secret"),
    kemOutput,
    cs.kdf.size,
    new Uint8Array()
  );
}
async function applyTreeMutations(ratchetTree, grouped, gc, sentByClient, authService, lifetimeConfig, s) {
  const treeAfterUpdate = await grouped.update.reduce(async (acc, { senderLeafIndex, proposal }) => {
    if (senderLeafIndex === void 0) throw new InternalError("No sender index found for update proposal");
    throwIfDefined(await validateLeafNodeUpdateOrCommit(proposal.update.leafNode, senderLeafIndex, gc, authService, s));
    throwIfDefined(
      await validateLeafNodeCredentialAndKeyUniqueness(ratchetTree, proposal.update.leafNode, senderLeafIndex)
    );
    return updateLeafNode(await acc, proposal.update.leafNode, toLeafIndex(senderLeafIndex));
  }, Promise.resolve(ratchetTree));
  const treeAfterRemove = grouped.remove.reduce((acc, { proposal }) => {
    throwIfDefined(validateRemove(proposal.remove, ratchetTree));
    return removeLeafNode(acc, toLeafIndex(proposal.remove.removed));
  }, treeAfterUpdate);
  const [treeAfterAdd, addedLeafNodes] = await grouped.add.reduce(
    async (acc, { proposal }) => {
      throwIfDefined(
        await validateKeyPackage(
          proposal.add.keyPackage,
          gc,
          ratchetTree,
          sentByClient,
          lifetimeConfig,
          authService,
          s
        )
      );
      const [tree, ws] = await acc;
      const [updatedTree, leafNodeIndex] = addLeafNode(tree, proposal.add.keyPackage.leafNode);
      return [
        updatedTree,
        [...ws, [nodeToLeafIndex(leafNodeIndex), proposal.add.keyPackage]]
      ];
    },
    Promise.resolve([treeAfterRemove, []])
  );
  return [treeAfterAdd, addedLeafNodes];
}
function addHistoricalReceiverData(state) {
  const withNew = addToMap(state.historicalReceiverData, state.groupContext.epoch, {
    secretTree: state.secretTree,
    ratchetTree: state.ratchetTree,
    senderDataSecret: state.keySchedule.senderDataSecret,
    groupContext: state.groupContext,
    resumptionPsk: state.keySchedule.resumptionPsk
  });
  const epochs = [...withNew.keys()];
  const result = epochs.length >= state.clientConfig.keyRetentionConfig.retainKeysForEpochs ? removeOldHistoricalReceiverData(withNew, state.clientConfig.keyRetentionConfig.retainKeysForEpochs) : [withNew, []];
  return result;
}
function removeOldHistoricalReceiverData(historicalReceiverData, max) {
  const sortedEpochs = [...historicalReceiverData.keys()].sort((a, b) => a < b ? -1 : 1);
  const cutoff = sortedEpochs.length - max;
  const toBeDeleted = new Array();
  const map = /* @__PURE__ */ new Map();
  for (const [n, epoch] of sortedEpochs.entries()) {
    const data = historicalReceiverData.get(epoch);
    if (n < cutoff) {
      toBeDeleted.push(...allSecretTreeValues(data.secretTree));
    } else {
      map.set(epoch, data);
    }
  }
  return [new Map(sortedEpochs.slice(-max).map((epoch) => [epoch, historicalReceiverData.get(epoch)])), []];
}

// ts-mls/src/privateMessage.ts
var privateMessageEncoder = contramapBufferEncoders(
  [varLenDataEncoder, uint64Encoder, contentTypeEncoder, varLenDataEncoder, varLenDataEncoder, varLenDataEncoder],
  (msg) => [msg.groupId, msg.epoch, msg.contentType, msg.authenticatedData, msg.encryptedSenderData, msg.ciphertext]
);
var encodePrivateMessage = encode(privateMessageEncoder);
var decodePrivateMessage = mapDecoders(
  [decodeVarLenData, decodeUint64, decodeContentType, decodeVarLenData, decodeVarLenData, decodeVarLenData],
  (groupId, epoch, contentType, authenticatedData, encryptedSenderData, ciphertext) => ({
    groupId,
    epoch,
    contentType,
    authenticatedData,
    encryptedSenderData,
    ciphertext
  })
);
var privateContentAADEncoder = contramapBufferEncoders(
  [varLenDataEncoder, uint64Encoder, contentTypeEncoder, varLenDataEncoder],
  (aad) => [aad.groupId, aad.epoch, aad.contentType, aad.authenticatedData]
);
var encodePrivateContentAAD = encode(privateContentAADEncoder);
var decodePrivateContentAAD = mapDecoders(
  [decodeVarLenData, decodeUint64, decodeContentType, decodeVarLenData],
  (groupId, epoch, contentType, authenticatedData) => ({
    groupId,
    epoch,
    contentType,
    authenticatedData
  })
);
function decodePrivateMessageContent(contentType) {
  switch (contentType) {
    case "application":
      return decoderWithPadding(
        mapDecoders([decodeVarLenData, decodeVarLenData], (applicationData, signature) => ({
          contentType,
          applicationData,
          auth: { contentType, signature }
        }))
      );
    case "proposal":
      return decoderWithPadding(
        mapDecoders([decodeProposal, decodeVarLenData], (proposal, signature) => ({
          contentType,
          proposal,
          auth: { contentType, signature }
        }))
      );
    case "commit":
      return decoderWithPadding(
        mapDecoders([decodeCommit, decodeVarLenData, decodeFramedContentAuthDataCommit], (commit, signature, auth) => ({
          contentType,
          commit,
          auth: { ...auth, signature, contentType }
        }))
      );
  }
}
function privateMessageContentEncoder(config) {
  return (msg) => {
    switch (msg.contentType) {
      case "application":
        return encoderWithPadding(
          contramapBufferEncoders(
            [varLenDataEncoder, framedContentAuthDataEncoder],
            (m) => [m.applicationData, m.auth]
          ),
          config
        )(msg);
      case "proposal":
        return encoderWithPadding(
          contramapBufferEncoders(
            [proposalEncoder, framedContentAuthDataEncoder],
            (m) => [m.proposal, m.auth]
          ),
          config
        )(msg);
      case "commit":
        return encoderWithPadding(
          contramapBufferEncoders(
            [commitEncoder, framedContentAuthDataEncoder],
            (m) => [m.commit, m.auth]
          ),
          config
        )(msg);
    }
  };
}
function encodePrivateMessageContent(config) {
  return encode(privateMessageContentEncoder(config));
}
async function decryptSenderData(msg, senderDataSecret, cs) {
  const key = await expandSenderDataKey(cs, senderDataSecret, msg.ciphertext);
  let nonce;
  let decrypted;
  try {
    nonce = await expandSenderDataNonce(cs, senderDataSecret, msg.ciphertext);
    const { groupId, epoch, contentType } = msg;
    const aad = encode(senderDataAADEncoder)({ groupId, epoch, contentType });
    decrypted = await cs.hpke.decryptAead(key, nonce, aad, msg.encryptedSenderData);
    const decoded = decodeSenderData(decrypted, 0);
    if (decoded === void 0 || decoded[1] !== decrypted.length) return void 0;
    const sender = decoded[0];
    return { ...sender, reuseGuard: sender.reuseGuard.slice() };
  } finally {
    zeroOutUint8Array(key);
    if (nonce !== void 0) zeroOutUint8Array(nonce);
    if (decrypted !== void 0) zeroOutUint8Array(decrypted);
  }
}
async function encryptSenderData(senderDataSecret, senderData, aad, ciphertext, cs) {
  const key = await expandSenderDataKey(cs, senderDataSecret, ciphertext);
  let nonce;
  let plaintext;
  try {
    nonce = await expandSenderDataNonce(cs, senderDataSecret, ciphertext);
    plaintext = encode(senderDataEncoder)(senderData);
    return await cs.hpke.encryptAead(key, nonce, encode(senderDataAADEncoder)(aad), plaintext);
  } finally {
    zeroOutUint8Array(key);
    if (nonce !== void 0) zeroOutUint8Array(nonce);
    if (plaintext !== void 0) zeroOutUint8Array(plaintext);
  }
}
function toAuthenticatedContent(content, msg, senderLeafIndex) {
  return {
    wireformat: "mls_private_message",
    content: {
      groupId: msg.groupId,
      epoch: msg.epoch,
      sender: {
        senderType: "member",
        leafIndex: senderLeafIndex
      },
      authenticatedData: msg.authenticatedData,
      ...content
    },
    auth: content.auth
  };
}
function encoderWithPadding(encoder, config) {
  return (t) => {
    const [len, write] = encoder(t);
    const totalLength = len + byteLengthToPad(len, config);
    return [
      totalLength,
      (offset, buffer) => {
        write(offset, buffer);
      }
    ];
  };
}
function decoderWithPadding(decoder) {
  return (bytes, offset) => {
    const result = decoder(bytes, offset);
    if (result === void 0) return void 0;
    const [decoded, innerOffset] = result;
    const paddingBytes = bytes.subarray(offset + innerOffset, bytes.length);
    const allZeroes = paddingBytes.every((byte2) => byte2 === 0);
    if (!allZeroes) return void 0;
    return [decoded, bytes.length];
  };
}

// ts-mls/src/messageProtection.ts
async function protectApplicationData(signKey, senderDataSecret, applicationData, authenticatedData, groupContext, secretTree, leafIndex, paddingConfig, cs) {
  const tbs = {
    protocolVersion: groupContext.version,
    wireformat: "mls_private_message",
    content: {
      contentType: "application",
      applicationData,
      groupId: groupContext.groupId,
      epoch: groupContext.epoch,
      sender: {
        senderType: "member",
        leafIndex
      },
      authenticatedData
    },
    senderType: "member",
    context: groupContext
  };
  const auth = await signFramedContentApplicationOrProposal(signKey, tbs, cs);
  const content = {
    ...tbs.content,
    auth
  };
  const result = await protect(
    senderDataSecret,
    authenticatedData,
    groupContext,
    secretTree,
    content,
    leafIndex,
    paddingConfig,
    cs
  );
  return { newSecretTree: result.tree, privateMessage: result.privateMessage, consumed: result.consumed };
}
async function protect(senderDataSecret, authenticatedData, groupContext, secretTree, content, leafIndex, config, cs) {
  const node = secretTree[leafToNodeIndex(toLeafIndex(leafIndex))];
  if (node === void 0) throw new InternalError("Bad node index for secret tree");
  const { newTree, generation, reuseGuard, nonce, key, consumed, discard } = await consumeRatchet(
    secretTree,
    leafToNodeIndex(toLeafIndex(leafIndex)),
    content.contentType,
    cs
  );
  const aad = {
    groupId: groupContext.groupId,
    epoch: groupContext.epoch,
    contentType: content.contentType,
    authenticatedData
  };
  let encodedContent;
  try {
    encodedContent = encodePrivateMessageContent(config)(content);
    const ciphertext = await cs.hpke.encryptAead(
      key,
      nonce,
      encode(privateContentAADEncoder)(aad),
      encodedContent
    );
    const senderData = { leafIndex, generation, reuseGuard };
    const senderAad = {
      groupId: groupContext.groupId,
      epoch: groupContext.epoch,
      contentType: content.contentType
    };
    const encryptedSenderData = await encryptSenderData(senderDataSecret, senderData, senderAad, ciphertext, cs);
    return {
      privateMessage: {
        groupId: groupContext.groupId,
        epoch: groupContext.epoch,
        encryptedSenderData,
        contentType: content.contentType,
        authenticatedData,
        ciphertext
      },
      tree: newTree,
      consumed,
      discard
    };
  } catch (error) {
    discard();
    throw error;
  } finally {
    if (encodedContent !== void 0) zeroOutUint8Array(encodedContent);
    zeroOutUint8Array(reuseGuard);
  }
}
async function unprotectPrivateMessage(senderDataSecret, msg, secretTree, ratchetTree, groupContext, config, cs, overrideSignatureKey, expectedLeafIndex) {
  const senderData = await decryptSenderData(msg, senderDataSecret, cs);
  if (senderData === void 0) throw new CodecError("Could not decode senderdata");
  let pending;
  let decrypted;
  const discard = () => {
    pending?.discard();
    if (decrypted !== void 0) zeroOutUint8Array(decrypted);
  };
  try {
    validateSenderData(senderData, ratchetTree);
    if (expectedLeafIndex !== void 0 && senderData.leafIndex !== expectedLeafIndex)
      throw new ValidationError("The group sender did not match the verified member.");
    pending = await ratchetToGeneration(secretTree, senderData, msg.contentType, config, cs);
    const { key, nonce, newTree, consumed } = pending;
    const aad = {
      groupId: msg.groupId,
      epoch: msg.epoch,
      contentType: msg.contentType,
      authenticatedData: msg.authenticatedData
    };
    decrypted = await cs.hpke.decryptAead(key, nonce, encode(privateContentAADEncoder)(aad), msg.ciphertext);
    const pmc = decodePrivateMessageContent(msg.contentType)(decrypted, 0)?.[0];
    if (pmc === void 0) throw new CodecError("Could not decode PrivateMessageContent");
    const content = toAuthenticatedContent(pmc, msg, senderData.leafIndex);
    const signaturePublicKey = overrideSignatureKey !== void 0 ? overrideSignatureKey : getSignaturePublicKeyFromLeafIndex(ratchetTree, toLeafIndex(senderData.leafIndex));
    const signatureValid = await verifyFramedContentSignature(
      signaturePublicKey,
      "mls_private_message",
      content.content,
      content.auth,
      groupContext,
      cs.signature
    );
    if (!signatureValid) throw new CryptoVerificationError("Signature invalid");
    return { tree: newTree, content, consumed, discard };
  } catch (error) {
    discard();
    throw error;
  } finally {
    zeroOutUint8Array(senderData.reuseGuard);
  }
}
function validateSenderData(senderData, tree) {
  if (tree[leafToNodeIndex(toLeafIndex(senderData.leafIndex))]?.nodeType !== "leaf")
    throw new ValidationError("SenderData did not point to a non-blank leaf node");
}

// ts-mls/src/publicMessage.ts
var publicMessageInfoEncoder = (info) => {
  switch (info.senderType) {
    case "member":
      return varLenDataEncoder(info.membershipTag);
    case "external":
    case "new_member_proposal":
    case "new_member_commit":
      return encVoid;
  }
};
var encodePublicMessageInfo = encode(publicMessageInfoEncoder);
function decodePublicMessageInfo(senderType) {
  switch (senderType) {
    case "member":
      return mapDecoder(decodeVarLenData, (membershipTag) => ({
        senderType,
        membershipTag
      }));
    case "external":
    case "new_member_proposal":
    case "new_member_commit":
      return succeedDecoder({ senderType });
  }
}
var publicMessageEncoder = contramapBufferEncoders(
  [framedContentEncoder, framedContentAuthDataEncoder, publicMessageInfoEncoder],
  (msg) => [msg.content, msg.auth, msg]
);
var encodePublicMessage = encode(publicMessageEncoder);
var decodePublicMessage = flatMapDecoder(
  decodeFramedContent,
  (content) => mapDecoders(
    [decodeFramedContentAuthData(content.contentType), decodePublicMessageInfo(content.sender.senderType)],
    (auth, info) => ({
      ...info,
      content,
      auth
    })
  )
);

// ts-mls/src/messageProtectionPublic.ts
async function protectPublicMessage(membershipKey, groupContext, content, cs) {
  if (content.content.contentType === "application") throw new UsageError("Can't make an application message public");
  if (content.content.sender.senderType == "member") {
    const authenticatedContent = {
      contentTbs: toTbs2(content.content, "mls_public_message", groupContext),
      auth: content.auth
    };
    const tag = await createMembershipTag(membershipKey, authenticatedContent, cs.hash);
    return {
      content: content.content,
      auth: content.auth,
      senderType: "member",
      membershipTag: tag
    };
  }
  return {
    content: content.content,
    auth: content.auth,
    senderType: content.content.sender.senderType
  };
}

// ts-mls/src/createCommit.ts
async function createCommit(context, options) {
  const { state, pskIndex = makePskIndex(state, {}), cipherSuite } = context;
  const {
    forceUpdatePath = false,
    wireAsPublicMessage = false,
    extraProposals = [],
    ratchetTreeExtension = false,
    authenticatedData = new Uint8Array(),
    groupInfoExtensions = []
  } = options ?? {};
  checkCanSendHandshakeMessages(state);
  const wireformat = wireAsPublicMessage ? "mls_public_message" : "mls_private_message";
  const allProposals = bundleAllProposals(state, extraProposals);
  const res = await applyProposals(
    state,
    allProposals,
    toLeafIndex(state.privatePath.leafIndex),
    pskIndex,
    true,
    cipherSuite
  );
  let pathSecrets = [];
  let nextLeafPrivateKey;
  let nextParentKeyPath;
  let commitSecret;
  let epochSecrets;
  let transferred = false;
  try {
    if (res.additionalResult.kind === "externalCommit") throw new UsageError("Cannot create externalCommit as a member");
    const suspendedPendingReinit = res.additionalResult.kind === "reinit" ? res.additionalResult.reinit : void 0;
    const excludeNodes = res.additionalResult.kind === "memberCommit" ? res.additionalResult.addedLeafNodes.map(([leafIndex]) => leafToNodeIndex(leafIndex)) : [];
    const [tree, updatePath, derivedPathSecrets, newPrivateKey] = res.needsUpdatePath || forceUpdatePath ? await createUpdatePath(
      res.tree,
      toLeafIndex(state.privatePath.leafIndex),
      state.groupContext,
      state.signaturePrivateKey,
      cipherSuite,
      excludeNodes
    ) : [res.tree, void 0, [], void 0];
    pathSecrets = derivedPathSecrets;
    nextLeafPrivateKey = newPrivateKey;
    const updatedExtensions = res.additionalResult.kind === "memberCommit" && res.additionalResult.extensions.length > 0 ? res.additionalResult.extensions : state.groupContext.extensions;
    const groupContextWithExtensions = { ...state.groupContext, extensions: updatedExtensions };
    nextParentKeyPath = await toPrivateKeyPath(pathToPathSecrets(pathSecrets), state.privatePath.leafIndex, cipherSuite);
    const privateKeys = mergePrivateKeyPaths(
      nextLeafPrivateKey === void 0 ? state.privatePath : updateLeafKey(state.privatePath, nextLeafPrivateKey),
      nextParentKeyPath
    );
    const lastPathSecret = pathSecrets.at(-1);
    commitSecret = lastPathSecret === void 0 ? new Uint8Array(cipherSuite.kdf.size) : await getCommitSecret(tree, toNodeIndex(lastPathSecret.nodeIndex), lastPathSecret.secret, cipherSuite.kdf);
    const { signature, framedContent } = await createContentCommitSignature(
      state.groupContext,
      wireformat,
      { proposals: allProposals, path: updatePath },
      { senderType: "member", leafIndex: state.privatePath.leafIndex },
      authenticatedData,
      state.signaturePrivateKey,
      cipherSuite.signature
    );
    const treeHash2 = await treeHashRoot(tree, cipherSuite.hash);
    const updatedGroupContext = await nextEpochContext(
      groupContextWithExtensions,
      wireformat,
      framedContent,
      signature,
      treeHash2,
      state.confirmationTag,
      cipherSuite.hash
    );
    epochSecrets = await initializeEpoch(
      state.keySchedule.initSecret,
      commitSecret,
      updatedGroupContext,
      res.pskSecret,
      cipherSuite.kdf
    );
    const confirmationTag = await createConfirmationTag(
      epochSecrets.keySchedule.confirmationKey,
      updatedGroupContext.confirmedTranscriptHash,
      cipherSuite.hash
    );
    const authData = {
      contentType: framedContent.contentType,
      signature,
      confirmationTag
    };
    const [commit, consumedSecrets] = await protectCommit(
      wireAsPublicMessage,
      state,
      authenticatedData,
      framedContent,
      authData,
      cipherSuite
    );
    const welcome = await createWelcome(
      ratchetTreeExtension,
      updatedGroupContext,
      confirmationTag,
      state,
      tree,
      cipherSuite,
      epochSecrets,
      res,
      pathSecrets,
      groupInfoExtensions
    );
    const groupActiveState = res.selfRemoved ? { kind: "removedFromGroup" } : suspendedPendingReinit !== void 0 ? { kind: "suspendedPendingReinit", reinit: suspendedPendingReinit } : { kind: "active" };
    const [historicalReceiverData, consumedEpochData] = addHistoricalReceiverData(state);
    const newState = {
      groupContext: updatedGroupContext,
      ratchetTree: tree,
      secretTree: await createSecretTree(leafWidth(tree.length), epochSecrets.encryptionSecret, cipherSuite.kdf),
      keySchedule: epochSecrets.keySchedule,
      privatePath: privateKeys,
      unappliedProposals: {},
      historicalReceiverData,
      confirmationTag,
      signaturePrivateKey: state.signaturePrivateKey,
      groupActiveState,
      clientConfig: state.clientConfig
    };
    const consumed = [...consumedSecrets, ...consumedEpochData, state.keySchedule.initSecret];
    transferred = true;
    return { newState, welcome, commit, consumed };
  } finally {
    for (const { secret } of pathSecrets) zeroOutUint8Array(secret);
    zeroOutUint8Array(res.pskSecret);
    if (commitSecret !== void 0) zeroOutUint8Array(commitSecret);
    if (epochSecrets !== void 0) {
      zeroOutUint8Array(epochSecrets.welcomeSecret);
      zeroOutUint8Array(epochSecrets.joinerSecret);
      zeroOutUint8Array(epochSecrets.encryptionSecret);
    }
    if (!transferred) {
      if (nextLeafPrivateKey !== void 0) zeroOutUint8Array(nextLeafPrivateKey);
      if (nextParentKeyPath !== void 0) {
        for (const key of Object.values(nextParentKeyPath.privateKeys)) zeroOutUint8Array(key);
      }
      if (epochSecrets !== void 0) {
        for (const secret of Object.values(epochSecrets.keySchedule)) zeroOutUint8Array(secret);
      }
    }
  }
}
function bundleAllProposals(state, extraProposals) {
  const refs = Object.keys(state.unappliedProposals).map((p) => ({
    proposalOrRefType: "reference",
    reference: base64ToBytes(p)
  }));
  const proposals = extraProposals.map((p) => ({ proposalOrRefType: "proposal", proposal: p }));
  return [...refs, ...proposals];
}
async function createWelcome(ratchetTreeExtension, groupContext, confirmationTag, state, tree, cs, epochSecrets, res, pathSecrets, extensions) {
  if (res.additionalResult.kind !== "memberCommit" || res.additionalResult.addedLeafNodes.length === 0) return;
  const groupInfo = ratchetTreeExtension ? await createGroupInfoWithRatchetTree(groupContext, confirmationTag, state, tree, extensions, cs) : await createGroupInfo(groupContext, confirmationTag, state, extensions, cs);
  const encryptedGroupInfo = await encryptGroupInfo(groupInfo, epochSecrets.welcomeSecret, cs);
  const secrets = [];
  for (const [leafNodeIndex, keyPackage] of res.additionalResult.addedLeafNodes) {
    secrets.push(
      await createEncryptedGroupSecrets(tree, leafNodeIndex, state, pathSecrets, cs, keyPackage, encryptedGroupInfo, epochSecrets, res)
    );
  }
  return { cipherSuite: groupContext.cipherSuite, secrets, encryptedGroupInfo };
}
async function createEncryptedGroupSecrets(tree, leafNodeIndex, state, pathSecrets, cs, keyPackage, encryptedGroupInfo, epochSecrets, res) {
  const nodeIndex = firstCommonAncestor(tree, leafNodeIndex, toLeafIndex(state.privatePath.leafIndex));
  const pathSecret = pathSecrets.find((ps) => ps.nodeIndex === nodeIndex);
  const pk = await cs.hpke.importPublicKey(keyPackage.initKey);
  const egs = await encryptGroupSecrets(
    pk,
    encryptedGroupInfo,
    { joinerSecret: epochSecrets.joinerSecret, pathSecret: pathSecret?.secret, psks: res.pskIds },
    cs.hpke
  );
  const ref = await makeKeyPackageRef(keyPackage, cs.hash);
  return { newMember: ref, encryptedGroupSecrets: { kemOutput: egs.enc, ciphertext: egs.ct } };
}
async function createGroupInfo(groupContext, confirmationTag, state, extensions, cs) {
  const groupInfoTbs = {
    groupContext,
    extensions,
    confirmationTag,
    signer: state.privatePath.leafIndex
  };
  return signGroupInfo(groupInfoTbs, state.signaturePrivateKey, cs.signature);
}
async function createGroupInfoWithRatchetTree(groupContext, confirmationTag, state, tree, extensions, cs) {
  const encodedTree = encode(ratchetTreeEncoder)(tree);
  const gi = await createGroupInfo(
    groupContext,
    confirmationTag,
    state,
    [...extensions, { extensionType: "ratchet_tree", extensionData: encodedTree }],
    cs
  );
  return gi;
}
async function protectCommit(publicMessage, state, authenticatedData, content, authData, cs) {
  const wireformat = publicMessage ? "mls_public_message" : "mls_private_message";
  const authenticatedContent = {
    wireformat,
    content,
    auth: authData
  };
  if (publicMessage) {
    const msg = await protectPublicMessage(
      state.keySchedule.membershipKey,
      state.groupContext,
      authenticatedContent,
      cs
    );
    return [{ version: "mls10", wireformat: "mls_public_message", publicMessage: msg }, []];
  } else {
    const res = await protect(
      state.keySchedule.senderDataSecret,
      authenticatedData,
      state.groupContext,
      state.secretTree,
      { ...content, auth: authData },
      state.privatePath.leafIndex,
      state.clientConfig.paddingConfig,
      cs
    );
    res.discard();
    return [{ version: "mls10", wireformat: "mls_private_message", privateMessage: res.privateMessage }, res.consumed];
  }
}

// ts-mls/src/createMessage.ts
async function createApplicationMessage(state, message, cs, authenticatedData = new Uint8Array()) {
  checkCanSendApplicationMessages(state);
  const result = await protectApplicationData(
    state.signaturePrivateKey,
    state.keySchedule.senderDataSecret,
    message,
    authenticatedData,
    state.groupContext,
    state.secretTree,
    state.privatePath.leafIndex,
    state.clientConfig.paddingConfig,
    cs
  );
  return {
    newState: { ...state, secretTree: result.newSecretTree },
    privateMessage: result.privateMessage,
    consumed: result.consumed
  };
}

// ts-mls/src/crypto/implementation/default/makeHashImpl.ts
function makeHashImpl(sc, h) {
  return {
    async digest(data) {
      const result = await sc.digest(h, toBufferSource(data));
      return new Uint8Array(result);
    },
    async mac(key, data) {
      const result = await sc.sign("HMAC", await importMacKey(key, h), toBufferSource(data));
      return new Uint8Array(result);
    },
    async verifyMac(key, mac, data) {
      return sc.verify("HMAC", await importMacKey(key, h), toBufferSource(mac), toBufferSource(data));
    }
  };
}
function importMacKey(rawKey, h) {
  return crypto.subtle.importKey(
    "raw",
    toBufferSource(rawKey),
    {
      name: "HMAC",
      hash: { name: h }
    },
    false,
    ["sign", "verify"]
  );
}

// hpke/packages/common/src/errors.ts
var HpkeError = class extends Error {
  constructor(e) {
    let message;
    if (e instanceof Error) {
      message = e.message;
    } else if (typeof e === "string") {
      message = e;
    } else {
      message = "";
    }
    super(message);
    this.name = this.constructor.name;
  }
};
var InvalidParamError = class extends HpkeError {
};
var SerializeError = class extends HpkeError {
};
var DeserializeError = class extends HpkeError {
};
var EncapError = class extends HpkeError {
};
var DecapError = class extends HpkeError {
};
var ExportError = class extends HpkeError {
};
var SealError = class extends HpkeError {
};
var OpenError = class extends HpkeError {
};
var MessageLimitReachedError = class extends HpkeError {
};
var DeriveKeyPairError = class extends HpkeError {
};
var NotSupportedError = class extends HpkeError {
};

// hpke/packages/common/src/algorithm.ts
async function loadSubtleCrypto() {
  if (globalThis !== void 0 && globalThis.crypto !== void 0) {
    return globalThis.crypto.subtle;
  }
  try {
    const { webcrypto } = await Promise.resolve().then(() => __toESM(require_crypto(), 1));
    return webcrypto.subtle;
  } catch (e) {
    throw new NotSupportedError(e);
  }
}
var NativeAlgorithm = class {
  _api = void 0;
  constructor() {
  }
  async _setup() {
    if (this._api !== void 0) {
      return;
    }
    this._api = await loadSubtleCrypto();
  }
};

// hpke/packages/common/src/consts.ts
var INPUT_LENGTH_LIMIT = 8192;
var INFO_LENGTH_LIMIT = 268435456;
var MINIMUM_PSK_LENGTH = 32;
var EMPTY = /* @__PURE__ */ new Uint8Array(0);

// hpke/packages/common/src/interfaces/kemInterface.ts
var SUITE_ID_HEADER_KEM = /* @__PURE__ */ new Uint8Array([
  75,
  69,
  77,
  0,
  0
]);

// hpke/packages/common/src/utils/misc.ts
var isCryptoKeyPair = (x) => typeof x === "object" && x !== null && typeof x.privateKey === "object" && typeof x.publicKey === "object";
function i2Osp(n, w) {
  if (w <= 0) {
    throw new Error("i2Osp: too small size");
  }
  if (n >= 256 ** w) {
    throw new Error("i2Osp: too large integer");
  }
  const ret = new Uint8Array(w);
  for (let i = 0; i < w && n; i++) {
    ret[w - (i + 1)] = n % 256;
    n = Math.floor(n / 256);
  }
  return ret;
}
function concat(...parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const ret = new Uint8Array(len);
  let offset = 0;
  for (const p of parts) {
    ret.set(p, offset);
    offset += p.length;
  }
  return ret;
}
function base64UrlToBytes(v) {
  const base64 = v.replace(/-/g, "+").replace(/_/g, "/");
  const byteString = atob(base64);
  const ret = new Uint8Array(byteString.length);
  for (let i = 0; i < byteString.length; i++) {
    ret[i] = byteString.charCodeAt(i);
  }
  return ret;
}
function bytesToBase64Url(v) {
  return btoa(String.fromCharCode(...v)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=*$/g, "");
}
var _cryptoApi;
function getCrypto() {
  if (_cryptoApi) return _cryptoApi;
  if (typeof globalThis !== "undefined" && globalThis.crypto !== void 0) {
    _cryptoApi = globalThis.crypto;
    return _cryptoApi;
  }
  try {
    if (typeof __require === "function") {
      const { webcrypto } = require_crypto();
      _cryptoApi = webcrypto;
      return _cryptoApi;
    }
  } catch {
  }
  throw new Error("crypto.getRandomValues must be defined");
}
async function loadCrypto() {
  try {
    return getCrypto();
  } catch {
    try {
      const { webcrypto } = await Promise.resolve().then(() => __toESM(require_crypto(), 1));
      _cryptoApi = webcrypto;
      return _cryptoApi;
    } catch (_e) {
      throw new Error("failed to load Crypto");
    }
  }
}
function xor(a, b) {
  if (a.byteLength !== b.byteLength) {
    throw new Error("xor: different length inputs");
  }
  const buf = new Uint8Array(a.byteLength);
  for (let i = 0; i < a.byteLength; i++) {
    buf[i] = a[i] ^ b[i];
  }
  return buf;
}

// hpke/packages/common/src/kdfs/hkdf.ts
var HPKE_VERSION = /* @__PURE__ */ new Uint8Array([
  72,
  80,
  75,
  69,
  45,
  118,
  49
]);
function toArrayBuffer(input) {
  if (input instanceof ArrayBuffer) {
    return input;
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice().buffer;
  }
  return new Uint8Array(input).slice().buffer;
}
function clearBuffer(buffer, input) {
  if (buffer !== void 0 && buffer !== input) {
    new Uint8Array(buffer).fill(0);
  }
}
var HkdfNative = class extends NativeAlgorithm {
  id = 1;
  // KdfId.HkdfSha256
  hashSize = 0;
  _suiteId = EMPTY;
  algHash = {
    name: "HMAC",
    hash: "SHA-256",
    length: 256
  };
  _fallbackExtract;
  /**
   * Uses WebCrypto HMAC for salts of any length when no callback is supplied.
   * Prefer omitting the callback and its JavaScript HMAC/SHA-2 imports to reduce
   * bundle size. Empty salts are normalized to hashSize zero bytes.
   *
   * @param fallbackExtract Optional legacy callback, taking precedence over
   * WebCrypto for nonempty salts whose length differs from hashSize.
   * Empty and hash-sized salts always use WebCrypto.
   */
  constructor(fallbackExtract) {
    super();
    this._fallbackExtract = fallbackExtract;
  }
  init(suiteId) {
    this._suiteId = suiteId;
  }
  buildLabeledIkm(label, ikm) {
    this._checkInit();
    return concat(HPKE_VERSION, this._suiteId, label, ikm);
  }
  buildLabeledInfo(label, info, len) {
    this._checkInit();
    return concat(
      // I2OSP(len, 2)
      new Uint8Array([len >> 8, len]),
      HPKE_VERSION,
      this._suiteId,
      label,
      info
    );
  }
  async extract(salt, ikm) {
    await this._setup();
    let saltBuf;
    let ikmBuf;
    let fallbackOutput;
    try {
      saltBuf = salt.byteLength === 0 ? new ArrayBuffer(this.hashSize) : toArrayBuffer(salt);
      ikmBuf = toArrayBuffer(ikm);
      if (saltBuf.byteLength !== this.hashSize && this._fallbackExtract !== void 0) {
        fallbackOutput = this._fallbackExtract(
          new Uint8Array(saltBuf),
          new Uint8Array(ikmBuf)
        ).buffer;
        return fallbackOutput;
      }
      const key = await this._api.importKey(
        "raw",
        saltBuf,
        { name: this.algHash.name, hash: this.algHash.hash },
        false,
        ["sign"]
      );
      return await this._api.sign("HMAC", key, ikmBuf);
    } finally {
      if (saltBuf !== fallbackOutput) clearBuffer(saltBuf, salt);
      if (ikmBuf !== fallbackOutput) clearBuffer(ikmBuf, ikm);
    }
  }
  async expand(prk, info, len) {
    await this._setup();
    if (len > 255 * this.hashSize) {
      throw new Error("Entropy limit reached");
    }
    const prkBuf = toArrayBuffer(prk);
    let key;
    try {
      key = await this._api.importKey(
        "raw",
        prkBuf,
        this.algHash,
        false,
        ["sign"]
      );
    } finally {
      clearBuffer(prkBuf, prk);
    }
    const okm = new Uint8Array(len);
    let prev;
    let infoBuf;
    try {
      infoBuf = toArrayBuffer(info);
      const mid = new Uint8Array(infoBuf);
      for (let counter = 1, offset = 0; offset < okm.length; counter++) {
        const previousLength = prev?.length ?? 0;
        const input = new Uint8Array(previousLength + mid.length + 1);
        try {
          if (prev !== void 0) {
            input.set(prev);
            prev.fill(0);
          }
          input.set(mid, previousLength);
          input[input.length - 1] = counter;
          prev = new Uint8Array(
            await this._api.sign("HMAC", key, input)
          );
        } finally {
          input.fill(0);
        }
        const block = prev.subarray(
          0,
          Math.min(prev.length, okm.length - offset)
        );
        okm.set(block, offset);
        offset += block.length;
      }
      return okm.buffer;
    } catch (e) {
      okm.fill(0);
      throw e;
    } finally {
      prev?.fill(0);
      clearBuffer(infoBuf, info);
    }
  }
  async extractAndExpand(salt, ikm, info, len) {
    await this._setup();
    const ikmBuf = toArrayBuffer(ikm);
    let baseKey;
    try {
      baseKey = await this._api.importKey(
        "raw",
        ikmBuf,
        "HKDF",
        false,
        ["deriveBits"]
      );
    } finally {
      clearBuffer(ikmBuf, ikm);
    }
    let saltBuf;
    let infoBuf;
    try {
      saltBuf = toArrayBuffer(salt);
      infoBuf = toArrayBuffer(info);
      return await this._api.deriveBits(
        {
          name: "HKDF",
          hash: this.algHash.hash,
          salt: saltBuf,
          info: infoBuf
        },
        baseKey,
        len * 8
      );
    } finally {
      clearBuffer(saltBuf, salt);
      clearBuffer(infoBuf, info);
    }
  }
  async labeledExtract(salt, label, ikm) {
    const labeledIkm = this.buildLabeledIkm(label, ikm);
    try {
      return await this.extract(salt, labeledIkm);
    } finally {
      labeledIkm.fill(0);
    }
  }
  async labeledExpand(prk, label, info, len) {
    const labeledInfo = this.buildLabeledInfo(label, info, len);
    try {
      return await this.expand(prk, labeledInfo, len);
    } finally {
      labeledInfo.fill(0);
    }
  }
  _checkInit() {
    if (this._suiteId === EMPTY) {
      throw new Error("Not initialized. Call init()");
    }
  }
};
var HkdfSha256Native = class extends HkdfNative {
  /** KdfId.HkdfSha256 (0x0001) */
  id = 1;
  // KdfId.HkdfSha256
  /** 32 */
  hashSize = 32;
  /** The parameters for Web Cryptography API */
  algHash = {
    name: "HMAC",
    hash: "SHA-256",
    length: 256
  };
};
var HkdfSha384Native = class extends HkdfNative {
  /** KdfId.HkdfSha384 (0x0002) */
  id = 2;
  // KdfId.HkdfSha384
  /** 48 */
  hashSize = 48;
  /** The parameters for Web Cryptography API */
  algHash = {
    name: "HMAC",
    hash: "SHA-384",
    length: 384
  };
};
var HkdfSha512Native = class extends HkdfNative {
  /** KdfId.HkdfSha512 (0x0003) */
  id = 3;
  // KdfId.HkdfSha512
  /** 64 */
  hashSize = 64;
  /** The parameters for Web Cryptography API */
  algHash = {
    name: "HMAC",
    hash: "SHA-512",
    length: 512
  };
};

// hpke/packages/common/src/kems/dhkem.ts
var LABEL_EAE_PRK = /* @__PURE__ */ new Uint8Array([
  101,
  97,
  101,
  95,
  112,
  114,
  107
]);
var LABEL_SHARED_SECRET = /* @__PURE__ */ new Uint8Array([
  115,
  104,
  97,
  114,
  101,
  100,
  95,
  115,
  101,
  99,
  114,
  101,
  116
]);
var Dhkem = class {
  id;
  secretSize = 0;
  encSize = 0;
  publicKeySize = 0;
  privateKeySize = 0;
  _prim;
  _kdf;
  constructor(id2, prim, kdf) {
    this.id = id2;
    this._prim = prim;
    this._kdf = kdf;
    const suiteId = new Uint8Array(SUITE_ID_HEADER_KEM);
    suiteId.set(i2Osp(this.id, 2), 3);
    this._kdf.init(suiteId);
  }
  async serializePublicKey(key) {
    return await this._prim.serializePublicKey(key);
  }
  async deserializePublicKey(key) {
    return await this._prim.deserializePublicKey(toArrayBuffer(key));
  }
  async serializePrivateKey(key) {
    return await this._prim.serializePrivateKey(key);
  }
  async deserializePrivateKey(key) {
    return await this._prim.deserializePrivateKey(toArrayBuffer(key));
  }
  async importKey(format, key, isPublic = true) {
    return await this._prim.importKey(format, key, isPublic);
  }
  async generateKeyPair() {
    return await this._prim.generateKeyPair();
  }
  async deriveKeyPair(ikm) {
    const rawIkm = toArrayBuffer(ikm);
    if (rawIkm.byteLength > INPUT_LENGTH_LIMIT) {
      throw new InvalidParamError("Too long ikm");
    }
    return await this._prim.deriveKeyPair(rawIkm);
  }
  async encap(params) {
    let ke;
    if (params.ekm === void 0) {
      ke = await this.generateKeyPair();
    } else if (isCryptoKeyPair(params.ekm)) {
      ke = params.ekm;
    } else {
      ke = await this.deriveKeyPair(params.ekm);
    }
    const enc = await this._prim.serializePublicKey(ke.publicKey);
    const pkrm = await this._prim.serializePublicKey(
      params.recipientPublicKey
    );
    let dh = EMPTY;
    let dh1 = EMPTY;
    let dh2 = EMPTY;
    try {
      dh1 = new Uint8Array(
        await this._prim.dh(ke.privateKey, params.recipientPublicKey)
      );
      dh = dh1;
      let pksm = EMPTY;
      if (params.senderKey !== void 0) {
        const sks = isCryptoKeyPair(params.senderKey) ? params.senderKey.privateKey : params.senderKey;
        dh2 = new Uint8Array(
          await this._prim.dh(sks, params.recipientPublicKey)
        );
        dh = concat(dh1, dh2);
        dh1.fill(0);
        dh2.fill(0);
        const pks = isCryptoKeyPair(params.senderKey) ? params.senderKey.publicKey : await this._prim.derivePublicKey(params.senderKey);
        pksm = new Uint8Array(await this._prim.serializePublicKey(pks));
      }
      const kemContext = concat(
        new Uint8Array(enc),
        new Uint8Array(pkrm),
        pksm
      );
      const sharedSecret = await this._generateSharedSecret(dh, kemContext);
      return {
        enc,
        sharedSecret
      };
    } catch (e) {
      throw new EncapError(e);
    } finally {
      dh.fill(0);
      dh1.fill(0);
      dh2.fill(0);
    }
  }
  async decap(params) {
    const enc = toArrayBuffer(params.enc);
    const pke = await this._prim.deserializePublicKey(enc);
    const skr = isCryptoKeyPair(params.recipientKey) ? params.recipientKey.privateKey : params.recipientKey;
    const pkr = isCryptoKeyPair(params.recipientKey) ? params.recipientKey.publicKey : await this._prim.derivePublicKey(params.recipientKey);
    const pkrm = await this._prim.serializePublicKey(pkr);
    let dh = EMPTY;
    let dh1 = EMPTY;
    let dh2 = EMPTY;
    try {
      dh1 = new Uint8Array(await this._prim.dh(skr, pke));
      dh = dh1;
      let pksm = EMPTY;
      if (params.senderPublicKey !== void 0) {
        dh2 = new Uint8Array(
          await this._prim.dh(skr, params.senderPublicKey)
        );
        dh = concat(dh1, dh2);
        dh1.fill(0);
        dh2.fill(0);
        pksm = new Uint8Array(
          await this._prim.serializePublicKey(params.senderPublicKey)
        );
      }
      const kemContext = concat(
        new Uint8Array(enc),
        new Uint8Array(pkrm),
        pksm
      );
      return await this._generateSharedSecret(dh, kemContext);
    } catch (e) {
      throw new DecapError(e);
    } finally {
      dh.fill(0);
      dh1.fill(0);
      dh2.fill(0);
    }
  }
  async _generateSharedSecret(dh, kemContext) {
    const labeledIkm = this._kdf.buildLabeledIkm(LABEL_EAE_PRK, dh);
    try {
      const labeledInfo = this._kdf.buildLabeledInfo(
        LABEL_SHARED_SECRET,
        kemContext,
        this.secretSize
      );
      return await this._kdf.extractAndExpand(
        EMPTY,
        labeledIkm,
        labeledInfo,
        this.secretSize
      );
    } finally {
      labeledIkm.fill(0);
    }
  }
};

// hpke/packages/common/src/interfaces/dhkemPrimitives.ts
var KEM_USAGES = ["deriveBits"];
var LABEL_DKP_PRK = /* @__PURE__ */ new Uint8Array([
  100,
  107,
  112,
  95,
  112,
  114,
  107
]);
var LABEL_SK = /* @__PURE__ */ new Uint8Array([115, 107]);

// hpke/packages/common/src/kems/dhkemPrimitives/ecDhkemPrimitives.ts
var LABEL_CANDIDATE = /* @__PURE__ */ new Uint8Array([
  99,
  97,
  110,
  100,
  105,
  100,
  97,
  116,
  101
]);
var EC_P_256 = {
  namedCurve: "P-256",
  size: 32,
  bitmask: 255,
  // deno-fmt-ignore
  pkcs8AlgId: /* @__PURE__ */ new Uint8Array([
    48,
    65,
    2,
    1,
    0,
    48,
    19,
    6,
    7,
    42,
    134,
    72,
    206,
    61,
    2,
    1,
    6,
    8,
    42,
    134,
    72,
    206,
    61,
    3,
    1,
    7,
    4,
    39,
    48,
    37,
    2,
    1,
    1,
    4,
    32
  ]),
  n: 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n
};
var EC_P_384 = {
  namedCurve: "P-384",
  size: 48,
  bitmask: 255,
  // deno-fmt-ignore
  pkcs8AlgId: /* @__PURE__ */ new Uint8Array([
    48,
    78,
    2,
    1,
    0,
    48,
    16,
    6,
    7,
    42,
    134,
    72,
    206,
    61,
    2,
    1,
    6,
    5,
    43,
    129,
    4,
    0,
    34,
    4,
    55,
    48,
    53,
    2,
    1,
    1,
    4,
    48
  ]),
  n: 0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973n
};
var EC_P_521 = {
  namedCurve: "P-521",
  size: 66,
  bitmask: 1,
  // deno-fmt-ignore
  pkcs8AlgId: /* @__PURE__ */ new Uint8Array([
    48,
    96,
    2,
    1,
    0,
    48,
    16,
    6,
    7,
    42,
    134,
    72,
    206,
    61,
    2,
    1,
    6,
    5,
    43,
    129,
    4,
    0,
    35,
    4,
    73,
    48,
    71,
    2,
    1,
    1,
    4,
    66
  ]),
  n: 0x01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409n
};
function bigIntToBytes(v, len) {
  const out = new Uint8Array(len);
  let n = v;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  if (n !== 0n) {
    throw new Error("Invalid coordinate length");
  }
  return out;
}
function lessThan(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return a[i] < b[i];
    }
  }
  return false;
}
function isZero(a) {
  let acc = 0;
  for (let i = 0; i < a.length; i++) {
    acc |= a[i];
  }
  return acc === 0;
}
var EcDhkemPrimitives = class extends NativeAlgorithm {
  _hkdf;
  _curve;
  _alg;
  _nPk;
  _nSk;
  /**
   * @param curve The curve parameters ({@link EC_P_256}, {@link EC_P_384} or {@link EC_P_521}).
   * @param hkdf The KDF used for DeriveKeyPair.
   */
  constructor(curve, hkdf) {
    super();
    this._hkdf = hkdf;
    this._curve = curve;
    this._alg = { name: "ECDH", namedCurve: curve.namedCurve };
    this._nPk = 1 + curve.size * 2;
    this._nSk = curve.size;
  }
  async serializePublicKey(key) {
    await this._setup();
    try {
      return await this._api.exportKey("raw", key);
    } catch (e) {
      throw new SerializeError(e);
    }
  }
  async deserializePublicKey(key) {
    await this._setup();
    try {
      return await this._importRawKey(toArrayBuffer(key), true);
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  async serializePrivateKey(key) {
    await this._setup();
    try {
      const jwk = await this._api.exportKey("jwk", key);
      if (!("d" in jwk)) {
        throw new Error("Not private key");
      }
      return base64UrlToBytes(jwk["d"]).buffer;
    } catch (e) {
      throw new SerializeError(e);
    }
  }
  async deserializePrivateKey(key) {
    await this._setup();
    try {
      return await this._importRawKey(toArrayBuffer(key), false);
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  async importKey(format, key, isPublic) {
    await this._setup();
    try {
      if (format === "raw") {
        return await this._importRawKey(key, isPublic);
      }
      if (key instanceof ArrayBuffer) {
        throw new Error("Invalid jwk key format");
      }
      return await this._importJWK(key, isPublic);
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  async generateKeyPair() {
    await this._setup();
    try {
      return await this._api.generateKey(
        this._alg,
        true,
        KEM_USAGES
      );
    } catch (e) {
      throw new NotSupportedError(e);
    }
  }
  async deriveKeyPair(ikm) {
    await this._setup();
    try {
      const rawIkm = toArrayBuffer(ikm);
      const dkpPrk = await this._hkdf.labeledExtract(
        EMPTY,
        LABEL_DKP_PRK,
        new Uint8Array(rawIkm)
      );
      const order = bigIntToBytes(this._curve.n, this._nSk);
      let sk;
      for (let counter = 0; sk === void 0; counter++) {
        if (counter > 255) {
          throw new Error("Faild to derive a key pair");
        }
        const bytes = new Uint8Array(
          await this._hkdf.labeledExpand(
            dkpPrk,
            LABEL_CANDIDATE,
            i2Osp(counter, 1),
            this._nSk
          )
        );
        bytes[0] = bytes[0] & this._curve.bitmask;
        if (!isZero(bytes) && lessThan(bytes, order)) {
          sk = await this._deserializePkcs8Key(bytes);
        }
        bytes.fill(0);
      }
      return {
        privateKey: sk,
        publicKey: await this.derivePublicKey(sk)
      };
    } catch (e) {
      throw new DeriveKeyPairError(e);
    }
  }
  async derivePublicKey(key) {
    await this._setup();
    const api = this._api;
    try {
      let jwk;
      try {
        jwk = await api.exportKey("jwk", key);
      } catch {
        jwk = await api.exportKey(
          "jwk",
          await api.importKey(
            "pkcs8",
            await api.exportKey("pkcs8", key),
            this._alg,
            true,
            KEM_USAGES
          )
        );
      }
      delete jwk["d"];
      delete jwk["key_ops"];
      return await api.importKey("jwk", jwk, this._alg, true, []);
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  async dh(sk, pk) {
    try {
      await this._setup();
      const bits = await this._api.deriveBits(
        {
          name: "ECDH",
          public: pk
        },
        sk,
        this._nSk * 8
      );
      return bits;
    } catch (e) {
      throw new SerializeError(e);
    }
  }
  async _importRawKey(key, isPublic) {
    if (isPublic && key.byteLength !== this._nPk) {
      throw new Error("Invalid public key for the ciphersuite");
    }
    if (!isPublic && key.byteLength !== this._nSk) {
      throw new Error("Invalid private key for the ciphersuite");
    }
    if (isPublic) {
      return await this._api.importKey(
        "raw",
        key,
        this._alg,
        true,
        []
      );
    }
    return await this._deserializePkcs8Key(new Uint8Array(key));
  }
  async _importJWK(key, isPublic) {
    if (typeof key.crv === "undefined" || key.crv !== this._alg.namedCurve) {
      throw new Error(`Invalid crv: ${key.crv}`);
    }
    if (isPublic) {
      if (typeof key.d !== "undefined") {
        throw new Error("Invalid key: `d` should not be set");
      }
      return await this._api.importKey(
        "jwk",
        key,
        this._alg,
        true,
        []
      );
    }
    if (typeof key.d === "undefined") {
      throw new Error("Invalid key: `d` not found");
    }
    return await this._api.importKey(
      "jwk",
      key,
      this._alg,
      true,
      KEM_USAGES
    );
  }
  async _deserializePkcs8Key(k) {
    const algId = this._curve.pkcs8AlgId;
    const pkcs8Key = new Uint8Array(algId.length + k.length);
    pkcs8Key.set(algId, 0);
    pkcs8Key.set(k, algId.length);
    try {
      return await this._api.importKey(
        "pkcs8",
        pkcs8Key,
        this._alg,
        true,
        KEM_USAGES
      );
    } finally {
      pkcs8Key.fill(0);
    }
  }
};

// hpke/packages/common/src/xCryptoKey.ts
var XCryptoKey = class {
  key;
  type;
  extractable = true;
  algorithm;
  usages;
  constructor(name, key, type, usages = []) {
    this.key = key;
    this.type = type;
    this.algorithm = { name };
    this.usages = usages;
    if (type === "public") {
      this.usages = [];
    }
  }
};

// hpke/packages/common/src/kems/dhkemPrimitives/xCurveNative.ts
var X_CURVE_X25519 = {
  name: "X25519",
  size: 32,
  // deno-fmt-ignore
  pkcs8AlgId: /* @__PURE__ */ new Uint8Array([
    48,
    46,
    2,
    1,
    0,
    48,
    5,
    6,
    3,
    43,
    101,
    110,
    4,
    34,
    4,
    32
  ]),
  basePoint: /* @__PURE__ */ (() => {
    const p = new Uint8Array(32);
    p[0] = 9;
    return p;
  })()
};
var XCurveNativeDhkemPrimitives = class extends NativeAlgorithm {
  _hkdf;
  _alg;
  _nPk;
  _nSk;
  _nDh;
  _pkcs8AlgId;
  _algName;
  _basePoint;
  /**
   * @param curve The curve parameters ({@link X_CURVE_X25519} or {@link X_CURVE_X448}).
   * @param hkdf The KDF used for DeriveKeyPair.
   */
  constructor(curve, hkdf) {
    super();
    this._algName = curve.name;
    this._alg = { name: curve.name };
    this._hkdf = hkdf;
    this._nPk = curve.size;
    this._nSk = curve.size;
    this._nDh = curve.size;
    this._pkcs8AlgId = curve.pkcs8AlgId;
    this._basePoint = curve.basePoint;
  }
  async serializePublicKey(key) {
    await this._setup();
    try {
      return await this._api.exportKey("raw", key);
    } catch (e) {
      throw new SerializeError(e);
    }
  }
  async deserializePublicKey(key) {
    await this._setup();
    try {
      return await this._importRawKey(toArrayBuffer(key), true);
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  async serializePrivateKey(key) {
    await this._setup();
    try {
      const jwk = await this._api.exportKey("jwk", key);
      if (!("d" in jwk)) {
        throw new Error("Not private key");
      }
      return base64UrlToBytes(jwk["d"]).buffer;
    } catch (e) {
      throw new SerializeError(e);
    }
  }
  async deserializePrivateKey(key) {
    await this._setup();
    let rawKey;
    try {
      rawKey = toArrayBuffer(key);
      return await this._importRawKey(rawKey, false);
    } catch (e) {
      throw new DeserializeError(e);
    } finally {
      clearBuffer(rawKey, key);
    }
  }
  async importKey(format, key, isPublic) {
    await this._setup();
    try {
      if (format === "raw") {
        return await this._importRawKey(key, isPublic);
      }
      if (key instanceof ArrayBuffer) {
        throw new Error("Invalid jwk key format");
      }
      return await this._importJWK(key, isPublic);
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  async generateKeyPair() {
    await this._setup();
    try {
      return await this._api.generateKey(
        this._algName,
        true,
        KEM_USAGES
      );
    } catch (e) {
      try {
        return await this._generateKeyPairFromRandomBytes();
      } catch {
        throw new NotSupportedError(e);
      }
    }
  }
  async deriveKeyPair(ikm) {
    await this._setup();
    let rawIkm;
    let dkpPrk;
    let rawSk;
    try {
      rawIkm = toArrayBuffer(ikm);
      dkpPrk = await this._hkdf.labeledExtract(
        EMPTY,
        LABEL_DKP_PRK,
        new Uint8Array(rawIkm)
      );
      rawSk = await this._hkdf.labeledExpand(
        dkpPrk,
        LABEL_SK,
        EMPTY,
        this._nSk
      );
      const sk = await this._deserializePkcs8Key(new Uint8Array(rawSk));
      return {
        privateKey: sk,
        publicKey: await this.derivePublicKey(sk)
      };
    } catch (e) {
      throw new DeriveKeyPairError(e);
    } finally {
      clearBuffer(rawIkm, ikm);
      clearBuffer(dkpPrk);
      clearBuffer(rawSk);
    }
  }
  async derivePublicKey(key) {
    await this._setup();
    try {
      const jwk = await this._api.exportKey("jwk", key);
      delete jwk["d"];
      delete jwk["key_ops"];
      return await this._api.importKey(
        "jwk",
        jwk,
        this._alg,
        true,
        []
      );
    } catch {
      try {
        const bp = await this._api.importKey(
          "raw",
          this._basePoint.buffer,
          this._alg,
          true,
          []
        );
        const bits = await this._api.deriveBits(
          {
            name: this._algName,
            public: bp
          },
          key,
          this._nPk * 8
        );
        return await this._api.importKey(
          "raw",
          bits,
          this._alg,
          true,
          []
        );
      } catch (e) {
        throw new DeserializeError(e);
      }
    }
  }
  async dh(sk, pk) {
    await this._setup();
    try {
      const bits = await this._api.deriveBits(
        {
          name: this._algName,
          public: pk
        },
        sk,
        this._nDh * 8
      );
      return bits;
    } catch (e) {
      throw new SerializeError(e);
    }
  }
  async _importRawKey(key, isPublic) {
    if (isPublic && key.byteLength !== this._nPk) {
      throw new Error("Invalid public key for the ciphersuite");
    }
    if (!isPublic && key.byteLength !== this._nSk) {
      throw new Error("Invalid private key for the ciphersuite");
    }
    if (isPublic) {
      return await this._api.importKey(
        "raw",
        key,
        this._alg,
        true,
        []
      );
    }
    return await this._deserializePkcs8Key(new Uint8Array(key));
  }
  async _importJWK(key, isPublic) {
    if (typeof key.kty === "undefined" || key.kty !== "OKP") {
      throw new Error(`Invalid kty: ${key.crv}`);
    }
    if (typeof key.crv === "undefined" || key.crv !== this._algName) {
      throw new Error(`Invalid crv: ${key.crv}`);
    }
    if (isPublic) {
      if (typeof key.d !== "undefined") {
        throw new Error("Invalid key: `d` should not be set");
      }
      return await this._api.importKey(
        "jwk",
        key,
        this._alg,
        true,
        []
      );
    }
    if (typeof key.d === "undefined") {
      throw new Error("Invalid key: `d` not found");
    }
    return await this._api.importKey(
      "jwk",
      key,
      this._alg,
      true,
      KEM_USAGES
    );
  }
  async _generateKeyPairFromRandomBytes() {
    const sk = new Uint8Array(this._nSk);
    try {
      (await loadCrypto()).getRandomValues(sk);
      const privateKey = await this._deserializePkcs8Key(sk);
      return {
        privateKey,
        publicKey: await this.derivePublicKey(privateKey)
      };
    } finally {
      sk.fill(0);
    }
  }
  async _deserializePkcs8Key(k) {
    const pkcs8Key = this._toPkcs8(k);
    try {
      return await this._api.importKey(
        "pkcs8",
        pkcs8Key,
        this._alg,
        true,
        KEM_USAGES
      );
    } catch (e) {
      if (k[0] !== 0) {
        throw e;
      }
      return await this._importLeadingZeroKey(k);
    } finally {
      pkcs8Key.fill(0);
    }
  }
  // Imports a private key whose first byte is 0x00 as a JWK, which WebKit
  // accepts. The public key (`x`) required for the JWK is computed from the
  // same key with the first byte set to 0x01: decoding the scalar clears the
  // low bits of the first byte (RFC 7748), so both have the same scalar and
  // therefore the same public key.
  async _importLeadingZeroKey(k) {
    const api = this._api;
    const alt = this._toPkcs8(k);
    alt[this._pkcs8AlgId.length] = 1;
    try {
      const altKey = await api.importKey(
        "pkcs8",
        alt,
        this._alg,
        true,
        KEM_USAGES
      );
      const { x } = await api.exportKey("jwk", altKey);
      return await api.importKey(
        "jwk",
        { kty: "OKP", crv: this._algName, x, d: bytesToBase64Url(k) },
        this._alg,
        true,
        KEM_USAGES
      );
    } finally {
      alt.fill(0);
    }
  }
  _toPkcs8(k) {
    const pkcs8Key = new Uint8Array(this._pkcs8AlgId.length + k.length);
    pkcs8Key.set(this._pkcs8AlgId, 0);
    pkcs8Key.set(k, this._pkcs8AlgId.length);
    return pkcs8Key;
  }
};

// hpke/packages/common/src/interfaces/aeadEncryptionContext.ts
var AEAD_USAGES = ["encrypt", "decrypt"];

// hpke/packages/common/src/utils/noble.ts
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function anumber(n, title = "") {
  if (!Number.isSafeInteger(n) || n < 0) {
    const prefix = title && `"${title}" `;
    throw new Error(`${prefix}expected integer >0, got ${n}`);
  }
}
function abytes(value, length, title = "") {
  const bytes = isBytes(value);
  const len = value?.length;
  const needsLen = length !== void 0;
  if (!bytes || needsLen && len !== length) {
    const prefix = title && `"${title}" `;
    const ofLen = needsLen ? ` of length ${length}` : "";
    const got = bytes ? `length=${len}` : `type=${typeof value}`;
    throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
  }
  return value;
}
function aexists(instance, checkFinished = true) {
  if (instance.destroyed) throw new Error("Hash instance has been destroyed");
  if (checkFinished && instance.finished) {
    throw new Error("Hash#digest() has already been called");
  }
}
function clean(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
var _endianTestBuffer = /* @__PURE__ */ new Uint32Array([287454020]);
var _endianTestBytes = /* @__PURE__ */ new Uint8Array(
  _endianTestBuffer.buffer
);
var isLE = _endianTestBytes[0] === 68;

// hpke/packages/common/src/hash/hash.ts
function ahash(h) {
  if (typeof h !== "function" || typeof h.create !== "function") {
    throw new Error("Hash must wrapped by utils.createHasher");
  }
  anumber(h.outputLen);
  anumber(h.blockLen);
}

// hpke/packages/common/src/hash/hmac.ts
var _HMAC = class {
  oHash;
  iHash;
  blockLen;
  outputLen;
  finished = false;
  destroyed = false;
  constructor(hash, key) {
    ahash(hash);
    abytes(key, void 0, "key");
    this.iHash = hash.create();
    if (typeof this.iHash.update !== "function") {
      throw new Error("Expected instance of class which extends utils.Hash");
    }
    this.blockLen = this.iHash.blockLen;
    this.outputLen = this.iHash.outputLen;
    const blockLen = this.blockLen;
    const pad = new Uint8Array(blockLen);
    pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
    for (let i = 0; i < pad.length; i++) pad[i] ^= 54;
    this.iHash.update(pad);
    this.oHash = hash.create();
    for (let i = 0; i < pad.length; i++) pad[i] ^= 54 ^ 92;
    this.oHash.update(pad);
    clean(pad);
  }
  update(buf) {
    aexists(this);
    this.iHash.update(buf);
    return this;
  }
  digestInto(out) {
    aexists(this);
    abytes(out, this.outputLen, "output");
    this.finished = true;
    this.iHash.digestInto(out);
    this.oHash.update(out);
    this.oHash.digestInto(out);
    this.destroy();
  }
  digest() {
    const out = new Uint8Array(this.oHash.outputLen);
    this.digestInto(out);
    return out;
  }
  _cloneInto(to) {
    to ||= Object.create(Object.getPrototypeOf(this), {});
    const { oHash, iHash, finished, destroyed, blockLen, outputLen } = this;
    to = to;
    to.finished = finished;
    to.destroyed = destroyed;
    to.blockLen = blockLen;
    to.outputLen = outputLen;
    to.oHash = oHash._cloneInto(to.oHash);
    to.iHash = iHash._cloneInto(to.iHash);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
  destroy() {
    this.destroyed = true;
    this.oHash.destroy();
    this.iHash.destroy();
  }
};
var hmac = (hash, key, message) => new _HMAC(hash, key).update(message).digest();
hmac.create = (hash, key) => new _HMAC(hash, key);

// hpke/packages/common/src/hash/u64.ts
var U32_MASK64 = 0xFFFFFFFFn;
var _32n = 32n;
function fromBig(n, le = false) {
  if (le) {
    return { h: Number(n & U32_MASK64), l: Number(n >> _32n & U32_MASK64) };
  }
  return {
    h: Number(n >> _32n & U32_MASK64) | 0,
    l: Number(n & U32_MASK64) | 0
  };
}
function split(lst, le = false) {
  const len = lst.length;
  const Ah = new Uint32Array(len);
  const Al = new Uint32Array(len);
  for (let i = 0; i < len; i++) {
    const { h, l } = fromBig(lst[i], le);
    [Ah[i], Al[i]] = [h, l];
  }
  return [Ah, Al];
}

// hpke/packages/common/src/hash/sha3.ts
var _0n = 0n;
var _1n = 1n;
var _2n = 2n;
var _7n = 7n;
var _256n = 256n;
var _0x71n = 0x71n;
var _SHA3_IOTA = [];
for (let round = 0, R = _1n; round < 24; round++) {
  let t = _0n;
  for (let j = 0; j < 7; j++) {
    R = (R << _1n ^ (R >> _7n) * _0x71n) % _256n;
    if (R & _2n) t ^= _1n << (_1n << BigInt(j)) - _1n;
  }
  _SHA3_IOTA.push(t);
}
var IOTAS = split(_SHA3_IOTA, true);
var SHA3_IOTA_H = IOTAS[0];
var SHA3_IOTA_L = IOTAS[1];

// hpke/packages/common/src/curve/modular.ts
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */

// hpke/packages/common/src/curve/curve.ts
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */

// hpke/packages/common/src/curve/montgomery.ts
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */

// hpke/packages/common/src/curve/x25519.ts
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */

// hpke/packages/core/src/aeads/aesGcm.ts
var AesGcmContext = class extends NativeAlgorithm {
  _rawKey;
  _key = void 0;
  constructor(key) {
    super();
    this._rawKey = toArrayBuffer(key);
  }
  async seal(iv, data, aad) {
    await this._setupKey();
    const alg = {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad)
    };
    const ct = await this._api.encrypt(
      alg,
      this._key,
      toArrayBuffer(data)
    );
    return ct;
  }
  async open(iv, data, aad) {
    await this._setupKey();
    const alg = {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad)
    };
    const pt = await this._api.decrypt(
      alg,
      this._key,
      toArrayBuffer(data)
    );
    return pt;
  }
  async _setupKey() {
    if (this._key !== void 0) {
      return;
    }
    await this._setup();
    const key = await this._importKey(this._rawKey);
    new Uint8Array(this._rawKey).fill(0);
    this._key = key;
    return;
  }
  async _importKey(key) {
    return await this._api.importKey(
      "raw",
      key,
      { name: "AES-GCM" },
      true,
      AEAD_USAGES
    );
  }
};
var Aes128Gcm = class {
  /** AeadId.Aes128Gcm (0x0001) */
  id = 1;
  // AeadId.Aes128Gcm
  /** 16 */
  keySize = 16;
  /** 12 */
  nonceSize = 12;
  /** 16 */
  tagSize = 16;
  createEncryptionContext(key) {
    return new AesGcmContext(key);
  }
};
var Aes256Gcm = class extends Aes128Gcm {
  /** AeadId.Aes256Gcm (0x0002) */
  id = 2;
  // AeadId.Aes256Gcm
  /** 32 */
  keySize = 32;
  /** 12 */
  nonceSize = 12;
  /** 16 */
  tagSize = 16;
};

// hpke/packages/core/src/exporterContext.ts
var LABEL_SEC = new Uint8Array([115, 101, 99]);
var clearContextSecrets = /* @__PURE__ */ Symbol();
var ExporterContextImpl = class {
  exporterSecret;
  _kdf;
  constructor(kdf, exporterSecret) {
    this._kdf = kdf;
    this.exporterSecret = exporterSecret;
  }
  seal(_data, _aad) {
    return Promise.reject(new NotSupportedError("Not supported"));
  }
  open(_data, _aad) {
    return Promise.reject(new NotSupportedError("Not supported"));
  }
  async export(exporterContext, len) {
    if (exporterContext.byteLength > INPUT_LENGTH_LIMIT) {
      throw new InvalidParamError("Too long exporter context");
    }
    const rawExporterContext = toArrayBuffer(exporterContext);
    try {
      return await this._kdf.labeledExpand(
        this.exporterSecret,
        LABEL_SEC,
        new Uint8Array(rawExporterContext),
        len
      );
    } catch (e) {
      throw new ExportError(e);
    } finally {
      clearBuffer(rawExporterContext, exporterContext);
    }
  }
  [clearContextSecrets]() {
    new Uint8Array(this.exporterSecret).fill(0);
  }
};
var RecipientExporterContextImpl = class extends ExporterContextImpl {
};
var SenderExporterContextImpl = class extends ExporterContextImpl {
  enc;
  constructor(kdf, exporterSecret, enc) {
    super(kdf, exporterSecret);
    this.enc = enc;
  }
};

// hpke/packages/core/src/encryptionContext.ts
var EncryptionContextImpl = class extends ExporterContextImpl {
  // The end-to-end encryption key information.
  _ctx;
  _rawKey;
  constructor(kdf, params) {
    super(kdf, params.exporterSecret);
    this._rawKey = params.key;
    this._ctx = {
      key: params.aead.createEncryptionContext(params.key),
      baseNonce: params.baseNonce,
      seq: params.seq
    };
  }
  [clearContextSecrets]() {
    super[clearContextSecrets]();
    new Uint8Array(this._rawKey).fill(0);
    this._ctx.baseNonce.fill(0);
  }
  computeNonce(k) {
    const seqBytes = i2Osp(k.seq, k.baseNonce.byteLength);
    return xor(k.baseNonce, seqBytes).buffer;
  }
  incrementSeq(k) {
    if (k.seq > Number.MAX_SAFE_INTEGER) {
      throw new MessageLimitReachedError("Message limit reached");
    }
    k.seq += 1;
    return;
  }
};

// hpke/packages/core/src/mutex.ts
var Mutex = class {
  #locked = Promise.resolve();
  async lock() {
    let releaseLock;
    const nextLock = new Promise((resolve) => {
      releaseLock = resolve;
    });
    const previousLock = this.#locked;
    this.#locked = nextLock;
    await previousLock;
    return releaseLock;
  }
};

// hpke/packages/core/src/recipientContext.ts
var RecipientContextImpl = class extends EncryptionContextImpl {
  #mutex;
  async open(data, aad = EMPTY.buffer) {
    this.#mutex ??= new Mutex();
    const release = await this.#mutex.lock();
    let pt;
    let nonce;
    let rawData;
    let rawAad;
    try {
      nonce = this.computeNonce(this._ctx);
      rawData = toArrayBuffer(data);
      rawAad = toArrayBuffer(aad);
      pt = await this._ctx.key.open(nonce, rawData, rawAad);
    } catch (e) {
      throw new OpenError(e);
    } finally {
      if (nonce !== pt) clearBuffer(nonce);
      if (rawData !== pt) clearBuffer(rawData, data);
      if (rawAad !== pt) clearBuffer(rawAad, aad);
      release();
    }
    this.incrementSeq(this._ctx);
    return pt;
  }
};

// hpke/packages/core/src/senderContext.ts
var SenderContextImpl = class extends EncryptionContextImpl {
  enc;
  #mutex;
  constructor(kdf, params, enc) {
    super(kdf, params);
    this.enc = enc;
  }
  async seal(data, aad = EMPTY.buffer) {
    this.#mutex ??= new Mutex();
    const release = await this.#mutex.lock();
    let ct;
    let nonce;
    let rawData;
    let rawAad;
    try {
      nonce = this.computeNonce(this._ctx);
      rawData = toArrayBuffer(data);
      rawAad = toArrayBuffer(aad);
      ct = await this._ctx.key.seal(nonce, rawData, rawAad);
    } catch (e) {
      throw new SealError(e);
    } finally {
      if (nonce !== ct) clearBuffer(nonce);
      if (rawData !== ct) clearBuffer(rawData, data);
      if (rawAad !== ct) clearBuffer(rawAad, aad);
      release();
    }
    this.incrementSeq(this._ctx);
    return ct;
  }
};

// hpke/packages/core/src/utils.ts
function checkAuthSupport(kem) {
  if ("auth" in kem && kem.auth === false) {
    throw new NotSupportedError(
      "Auth and AuthPSK modes are not supported by this KEM"
    );
  }
}

// hpke/packages/core/src/cipherSuiteNative.ts
var LABEL_BASE_NONCE = new Uint8Array([
  98,
  97,
  115,
  101,
  95,
  110,
  111,
  110,
  99,
  101
]);
var LABEL_EXP = new Uint8Array([101, 120, 112]);
var LABEL_INFO_HASH = new Uint8Array([
  105,
  110,
  102,
  111,
  95,
  104,
  97,
  115,
  104
]);
var LABEL_KEY = new Uint8Array([107, 101, 121]);
var LABEL_PSK_ID_HASH = new Uint8Array([
  112,
  115,
  107,
  95,
  105,
  100,
  95,
  104,
  97,
  115,
  104
]);
var LABEL_SECRET = new Uint8Array([115, 101, 99, 114, 101, 116]);
var SUITE_ID_HEADER_HPKE = new Uint8Array([
  72,
  80,
  75,
  69,
  0,
  0,
  0,
  0,
  0,
  0
]);
var CipherSuiteNative = class extends NativeAlgorithm {
  _kem;
  _kdf;
  _aead;
  _suiteId;
  /**
   * @param params A set of parameters for building a cipher suite.
   *
   * If the error occurred, throws {@link InvalidParamError}.
   *
   * @throws {@link InvalidParamError}
   */
  constructor(params) {
    super();
    if (typeof params.kem === "number") {
      throw new InvalidParamError("KemId cannot be used");
    }
    this._kem = params.kem;
    if (typeof params.kdf === "number") {
      throw new InvalidParamError("KdfId cannot be used");
    }
    this._kdf = params.kdf;
    if (typeof params.aead === "number") {
      throw new InvalidParamError("AeadId cannot be used");
    }
    this._aead = params.aead;
    this._suiteId = new Uint8Array(SUITE_ID_HEADER_HPKE);
    this._suiteId.set(i2Osp(this._kem.id, 2), 4);
    this._suiteId.set(i2Osp(this._kdf.id, 2), 6);
    this._suiteId.set(i2Osp(this._aead.id, 2), 8);
    this._kdf.init(this._suiteId);
  }
  /**
   * Gets the KEM context of the ciphersuite.
   */
  get kem() {
    return this._kem;
  }
  /**
   * Gets the KDF context of the ciphersuite.
   */
  get kdf() {
    return this._kdf;
  }
  /**
   * Gets the AEAD context of the ciphersuite.
   */
  get aead() {
    return this._aead;
  }
  /**
   * Creates an encryption context for a sender.
   *
   * If the error occurred, throws {@link DecapError} | {@link ValidationError}.
   *
   * @param params A set of parameters for the sender encryption context.
   * @returns A sender encryption context.
   * @throws {@link NotSupportedError} if the KEM does not support authentication.
   * @throws {@link EncapError}, {@link ValidationError}
   */
  async createSenderContext(params) {
    if (params.senderKey !== void 0) {
      checkAuthSupport(this._kem);
    }
    this._validateInputLength(params);
    await this._setup();
    const dh = await this._kem.encap(params);
    try {
      const mode = (params.psk !== void 0 ? 1 : 0) | (params.senderKey !== void 0 ? 2 : 0);
      return await this._keyScheduleS(mode, dh.sharedSecret, dh.enc, params);
    } finally {
      new Uint8Array(dh.sharedSecret).fill(0);
    }
  }
  /**
   * Creates an encryption context for a recipient.
   *
   * If the error occurred, throws {@link DecapError}
   * | {@link DeserializeError} | {@link ValidationError}.
   *
   * @param params A set of parameters for the recipient encryption context.
   * @returns A recipient encryption context.
   * @throws {@link NotSupportedError} if the KEM does not support authentication.
   * @throws {@link DecapError}, {@link DeserializeError}, {@link ValidationError}
   */
  async createRecipientContext(params) {
    if (params.senderPublicKey !== void 0) {
      checkAuthSupport(this._kem);
    }
    this._validateInputLength(params);
    await this._setup();
    const sharedSecret = await this._kem.decap(params);
    try {
      const mode = (params.psk !== void 0 ? 1 : 0) | (params.senderPublicKey !== void 0 ? 2 : 0);
      return await this._keyScheduleR(mode, sharedSecret, params);
    } finally {
      new Uint8Array(sharedSecret).fill(0);
    }
  }
  /**
   * Encrypts a message to a recipient.
   *
   * If the error occurred, throws `EncapError` | `MessageLimitReachedError` | `SealError` | `ValidationError`.
   *
   * @param params A set of parameters for building a sender encryption context.
   * @param pt A plain text as bytes to be encrypted.
   * @param aad Additional authenticated data as bytes fed by an application.
   * @returns A cipher text and an encapsulated key as bytes.
   * @throws {@link EncapError}, {@link MessageLimitReachedError}, {@link SealError}, {@link ValidationError}
   */
  async seal(params, pt, aad = EMPTY.buffer) {
    const ctx = await this.createSenderContext(params);
    try {
      return { ct: await ctx.seal(pt, aad), enc: ctx.enc };
    } finally {
      if (ctx instanceof ExporterContextImpl) ctx[clearContextSecrets]();
    }
  }
  /**
   * Decrypts a message from a sender.
   *
   * If the error occurred, throws `DecapError` | `DeserializeError` | `OpenError` | `ValidationError`.
   *
   * @param params A set of parameters for building a recipient encryption context.
   * @param ct An encrypted text as bytes to be decrypted.
   * @param aad Additional authenticated data as bytes fed by an application.
   * @returns A decrypted plain text as bytes.
   * @throws {@link DecapError}, {@link DeserializeError}, {@link OpenError}, {@link ValidationError}
   */
  async open(params, ct, aad = EMPTY.buffer) {
    const ctx = await this.createRecipientContext(params);
    try {
      return await ctx.open(ct, aad);
    } finally {
      if (ctx instanceof ExporterContextImpl) ctx[clearContextSecrets]();
    }
  }
  // private verifyPskInputs(mode: Mode, params: KeyScheduleParams) {
  //   const gotPsk = (params.psk !== undefined);
  //   const gotPskId = (params.psk !== undefined && params.psk.id.byteLength > 0);
  //   if (gotPsk !== gotPskId) {
  //     throw new Error('Inconsistent PSK inputs');
  //   }
  //   if (gotPsk && (mode === Mode.Base || mode === Mode.Auth)) {
  //     throw new Error('PSK input provided when not needed');
  //   }
  //   if (!gotPsk && (mode === Mode.Psk || mode === Mode.AuthPsk)) {
  //     throw new Error('Missing required PSK input');
  //   }
  //   return;
  // }
  async _keySchedule(mode, sharedSecret, params) {
    const pskId = params.psk?.id;
    const info = params.info;
    const psk = params.psk?.key;
    const hash = async (label, value) => {
      const raw = value === void 0 ? void 0 : toArrayBuffer(value);
      try {
        return await this._kdf.labeledExtract(
          EMPTY,
          label,
          raw === void 0 ? EMPTY : new Uint8Array(raw)
        );
      } finally {
        clearBuffer(raw, value);
      }
    };
    let pskIdHash;
    let infoHash;
    let keyScheduleContext;
    let ikm;
    let exporterSecret;
    let key;
    let baseNonce;
    try {
      pskIdHash = await hash(LABEL_PSK_ID_HASH, pskId);
      infoHash = await hash(LABEL_INFO_HASH, info);
      keyScheduleContext = concat(
        new Uint8Array([mode]),
        new Uint8Array(pskIdHash),
        new Uint8Array(infoHash)
      );
      const rawPsk = psk === void 0 ? void 0 : toArrayBuffer(psk);
      try {
        ikm = this._kdf.buildLabeledIkm(
          LABEL_SECRET,
          rawPsk === void 0 ? EMPTY : new Uint8Array(rawPsk)
        );
      } finally {
        clearBuffer(rawPsk, psk);
      }
      const labeledIkm = ikm;
      const context = keyScheduleContext;
      const expand = async (label, length) => {
        const labeledInfo = this._kdf.buildLabeledInfo(label, context, length);
        try {
          return await this._kdf.extractAndExpand(
            sharedSecret,
            labeledIkm,
            labeledInfo,
            length
          );
        } finally {
          labeledInfo.fill(0);
        }
      };
      exporterSecret = await expand(LABEL_EXP, this._kdf.hashSize);
      if (this._aead.id === 65535) {
        return { aead: this._aead, exporterSecret };
      }
      key = await expand(LABEL_KEY, this._aead.keySize);
      baseNonce = await expand(LABEL_BASE_NONCE, this._aead.nonceSize);
      return {
        aead: this._aead,
        exporterSecret,
        key,
        baseNonce: new Uint8Array(baseNonce),
        seq: 0
      };
    } catch (e) {
      clearBuffer(exporterSecret);
      clearBuffer(key);
      clearBuffer(baseNonce);
      throw e;
    } finally {
      clearBuffer(pskIdHash);
      clearBuffer(infoHash);
      keyScheduleContext?.fill(0);
      ikm?.fill(0);
    }
  }
  async _keyScheduleS(mode, sharedSecret, enc, params) {
    const res = await this._keySchedule(mode, sharedSecret, params);
    if (res.key === void 0) {
      return new SenderExporterContextImpl(this._kdf, res.exporterSecret, enc);
    }
    try {
      return new SenderContextImpl(this._kdf, res, enc);
    } catch (e) {
      this._clearKeySchedule(res);
      throw e;
    }
  }
  async _keyScheduleR(mode, sharedSecret, params) {
    const res = await this._keySchedule(mode, sharedSecret, params);
    if (res.key === void 0) {
      return new RecipientExporterContextImpl(this._kdf, res.exporterSecret);
    }
    try {
      return new RecipientContextImpl(this._kdf, res);
    } catch (e) {
      this._clearKeySchedule(res);
      throw e;
    }
  }
  _clearKeySchedule(params) {
    new Uint8Array(params.exporterSecret).fill(0);
    clearBuffer(params.key);
    params.baseNonce?.fill(0);
  }
  _validateInputLength(params) {
    if (params.info !== void 0 && params.info.byteLength > INFO_LENGTH_LIMIT) {
      throw new InvalidParamError("Too long info");
    }
    if (params.psk !== void 0) {
      if (params.psk.key.byteLength < MINIMUM_PSK_LENGTH) {
        throw new InvalidParamError(
          `PSK must have at least ${MINIMUM_PSK_LENGTH} bytes`
        );
      }
      if (params.psk.key.byteLength > INPUT_LENGTH_LIMIT) {
        throw new InvalidParamError("Too long psk.key");
      }
      if (params.psk.id.byteLength > INPUT_LENGTH_LIMIT) {
        throw new InvalidParamError("Too long psk.id");
      }
    }
    return;
  }
};

// hpke/packages/core/src/kems/dhkemNative.ts
var DhkemP256HkdfSha256Native = class extends Dhkem {
  id = 16;
  // KemId.DhkemP256HkdfSha256
  secretSize = 32;
  encSize = 65;
  publicKeySize = 65;
  privateKeySize = 32;
  constructor() {
    const kdf = new HkdfSha256Native();
    const prim = new EcDhkemPrimitives(EC_P_256, kdf);
    super(16, prim, kdf);
  }
};
var DhkemP384HkdfSha384Native = class extends Dhkem {
  id = 17;
  // KemId.DhkemP384HkdfSha384
  secretSize = 48;
  encSize = 97;
  publicKeySize = 97;
  privateKeySize = 48;
  constructor() {
    const kdf = new HkdfSha384Native();
    const prim = new EcDhkemPrimitives(EC_P_384, kdf);
    super(17, prim, kdf);
  }
};
var DhkemP521HkdfSha512Native = class extends Dhkem {
  id = 18;
  // KemId.DhkemP521HkdfSha512
  secretSize = 64;
  encSize = 133;
  publicKeySize = 133;
  privateKeySize = 64;
  constructor() {
    const kdf = new HkdfSha512Native();
    const prim = new EcDhkemPrimitives(EC_P_521, kdf);
    super(18, prim, kdf);
  }
};

// hpke/packages/core/src/native.ts
var CipherSuite = class extends CipherSuiteNative {
};
var DhkemP256HkdfSha256 = class extends DhkemP256HkdfSha256Native {
};
var DhkemP384HkdfSha384 = class extends DhkemP384HkdfSha384Native {
};
var DhkemP521HkdfSha512 = class extends DhkemP521HkdfSha512Native {
};
var HkdfSha256 = class extends HkdfSha256Native {
};
var HkdfSha384 = class extends HkdfSha384Native {
};
var HkdfSha512 = class extends HkdfSha512Native {
};

// hpke/packages/core/src/kems/dhkemX25519.ts
var DhkemX25519HkdfSha256 = class extends Dhkem {
  /** KemId.DhkemX25519HkdfSha256 (0x0020) */
  id = 32;
  // KemId.DhkemX25519HkdfSha256
  /** 32 */
  secretSize = 32;
  /** 32 */
  encSize = 32;
  /** 32 */
  publicKeySize = 32;
  /** 32 */
  privateKeySize = 32;
  constructor() {
    const kdf = new HkdfSha256Native();
    super(
      32,
      /* KemId.DhkemX25519HkdfSha256 */
      new XCurveNativeDhkemPrimitives(X_CURVE_X25519, kdf),
      kdf
    );
  }
};

// ts-mls/src/crypto/implementation/hpke.ts
async function makeGenericHpke(hpkealg, aead, cs) {
  return {
    async open(privateKey, kemOutput, ciphertext, info, aad) {
      try {
        const result = await cs.open(
          { recipientKey: privateKey, enc: bytesToArrayBuffer(kemOutput), info: bytesToArrayBuffer(info) },
          bytesToArrayBuffer(ciphertext),
          aad ? bytesToArrayBuffer(aad) : new ArrayBuffer()
        );
        return new Uint8Array(result);
      } catch (e) {
        throw new CryptoError(`${e}`);
      }
    },
    async seal(publicKey, plaintext, info, aad) {
      const result = await cs.seal(
        { recipientPublicKey: publicKey, info: bytesToArrayBuffer(info) },
        bytesToArrayBuffer(plaintext),
        aad ? bytesToArrayBuffer(aad) : new ArrayBuffer()
      );
      return {
        ct: new Uint8Array(result.ct),
        enc: new Uint8Array(result.enc)
      };
    },
    async exportSecret(publicKey, exporterContext, length, info) {
      const context = await cs.createSenderContext({ recipientPublicKey: publicKey, info: bytesToArrayBuffer(info) });
      return {
        enc: new Uint8Array(context.enc),
        secret: new Uint8Array(await context.export(bytesToArrayBuffer(exporterContext), length))
      };
    },
    async importSecret(privateKey, exporterContext, kemOutput, length, info) {
      try {
        const context = await cs.createRecipientContext({
          recipientKey: privateKey,
          info: bytesToArrayBuffer(info),
          enc: bytesToArrayBuffer(kemOutput)
        });
        return new Uint8Array(await context.export(bytesToArrayBuffer(exporterContext), length));
      } catch (e) {
        throw new CryptoError(`${e}`);
      }
    },
    async importPrivateKey(k) {
      try {
        const key = hpkealg.kem === "DHKEM-P521-HKDF-SHA512" ? prepadPrivateKeyP521(k) : k;
        return await cs.kem.deserializePrivateKey(bytesToArrayBuffer(key));
      } catch (e) {
        throw new CryptoError(`${e}`);
      }
    },
    async importPublicKey(k) {
      try {
        return await cs.kem.deserializePublicKey(bytesToArrayBuffer(k));
      } catch (e) {
        throw new CryptoError(`${e}`);
      }
    },
    async exportPublicKey(k) {
      return new Uint8Array(await cs.kem.serializePublicKey(k));
    },
    async exportPrivateKey(k) {
      const serialized = new Uint8Array(await cs.kem.serializePrivateKey(k));
      return k instanceof XCryptoKey && serialized.buffer === k.key.buffer ? serialized.slice() : serialized;
    },
    destroyPrivateKey(k) {
      if (k instanceof XCryptoKey) k.key.fill(0);
    },
    async encryptAead(key, nonce, aad, plaintext) {
      return aead.encrypt(key, nonce, aad ? aad : new Uint8Array(), plaintext);
    },
    async decryptAead(key, nonce, aad, ciphertext) {
      try {
        return await aead.decrypt(key, nonce, aad ? aad : new Uint8Array(), ciphertext);
      } catch (e) {
        throw new CryptoError(`${e}`);
      }
    },
    async deriveKeyPair(ikm) {
      const kp = await cs.kem.deriveKeyPair(bytesToArrayBuffer(ikm));
      return { privateKey: kp.privateKey, publicKey: kp.publicKey };
    },
    async generateKeyPair() {
      const kp = await cs.kem.generateKeyPair();
      return { privateKey: kp.privateKey, publicKey: kp.publicKey };
    },
    keyLength: cs.aead.keySize,
    nonceLength: cs.aead.nonceSize
  };
}
function prepadPrivateKeyP521(k) {
  const lengthDifference = 66 - k.byteLength;
  return concatUint8Arrays(new Uint8Array(lengthDifference), k);
}

// ts-mls/src/crypto/implementation/default/makeAead.ts
async function makeAead(aeadAlg) {
  switch (aeadAlg) {
    case "AES128GCM":
      return [
        {
          encrypt(key, nonce, aad, plaintext) {
            return encryptAesGcm(key, nonce, aad, plaintext);
          },
          decrypt(key, nonce, aad, ciphertext) {
            return decryptAesGcm(key, nonce, aad, ciphertext);
          }
        },
        new Aes128Gcm()
      ];
    case "AES256GCM":
      return [
        {
          encrypt(key, nonce, aad, plaintext) {
            return encryptAesGcm(key, nonce, aad, plaintext);
          },
          decrypt(key, nonce, aad, ciphertext) {
            return decryptAesGcm(key, nonce, aad, ciphertext);
          }
        },
        new Aes256Gcm()
      ];
    case "CHACHA20POLY1305":
      try {
        const { Chacha20Poly1305 } = await Promise.resolve().then(() => __toESM(require_chacha20poly1305(), 1));
        const { chacha20poly1305 } = await Promise.resolve().then(() => __toESM(require_chacha(), 1));
        return [
          {
            async encrypt(key, nonce, aad, plaintext) {
              return chacha20poly1305(key, nonce, aad).encrypt(plaintext);
            },
            async decrypt(key, nonce, aad, ciphertext) {
              return chacha20poly1305(key, nonce, aad).decrypt(ciphertext);
            }
          },
          new Chacha20Poly1305()
        ];
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@hpke/chacha20poly1305' is not installed. Please install it to use this feature."
        );
      }
  }
}
async function encryptAesGcm(key, nonce, aad, plaintext) {
  const cryptoKey = await crypto.subtle.importKey("raw", toBufferSource(key), { name: "AES-GCM" }, false, ["encrypt"]);
  const params = {
    name: "AES-GCM",
    iv: toBufferSource(nonce)
  };
  if (aad.length > 0) {
    params.additionalData = toBufferSource(aad);
  }
  const result = await crypto.subtle.encrypt(params, cryptoKey, toBufferSource(plaintext));
  return new Uint8Array(result);
}
async function decryptAesGcm(key, nonce, aad, ciphertext) {
  const cryptoKey = await crypto.subtle.importKey("raw", toBufferSource(key), { name: "AES-GCM" }, false, ["decrypt"]);
  const params = {
    name: "AES-GCM",
    iv: toBufferSource(nonce)
  };
  if (aad.length > 0) {
    params.additionalData = toBufferSource(aad);
  }
  const result = await crypto.subtle.decrypt(params, cryptoKey, toBufferSource(ciphertext));
  return new Uint8Array(result);
}

// ts-mls/src/crypto/implementation/default/makeKdfImpl.ts
function makeKdfImpl(k) {
  return {
    async extract(salt, ikm) {
      const result = await k.extract(bytesToArrayBuffer(salt), bytesToArrayBuffer(ikm));
      return new Uint8Array(result);
    },
    async expand(prk, info, len) {
      const result = await k.expand(bytesToArrayBuffer(prk), bytesToArrayBuffer(info), len);
      return new Uint8Array(result);
    },
    size: k.hashSize
  };
}
function makeKdf(kdfAlg) {
  switch (kdfAlg) {
    case "HKDF-SHA256":
      return new HkdfSha256();
    case "HKDF-SHA384":
      return new HkdfSha384();
    case "HKDF-SHA512":
      return new HkdfSha512();
  }
}

// node_modules/mlkem/esm/src/errors.js
var MlKemError = class extends Error {
  constructor(e) {
    let message;
    if (e instanceof Error) {
      message = e.message;
    } else if (typeof e === "string") {
      message = e;
    } else {
      message = "";
    }
    super(message);
    this.name = this.constructor.name;
  }
};

// node_modules/mlkem/esm/src/consts.js
var N = 256;
var Q = 3329;
var Q_INV = 62209;
var NTT_ZETAS = [
  2285,
  2571,
  2970,
  1812,
  1493,
  1422,
  287,
  202,
  3158,
  622,
  1577,
  182,
  962,
  2127,
  1855,
  1468,
  573,
  2004,
  264,
  383,
  2500,
  1458,
  1727,
  3199,
  2648,
  1017,
  732,
  608,
  1787,
  411,
  3124,
  1758,
  1223,
  652,
  2777,
  1015,
  2036,
  1491,
  3047,
  1785,
  516,
  3321,
  3009,
  2663,
  1711,
  2167,
  126,
  1469,
  2476,
  3239,
  3058,
  830,
  107,
  1908,
  3082,
  2378,
  2931,
  961,
  1821,
  2604,
  448,
  2264,
  677,
  2054,
  2226,
  430,
  555,
  843,
  2078,
  871,
  1550,
  105,
  422,
  587,
  177,
  3094,
  3038,
  2869,
  1574,
  1653,
  3083,
  778,
  1159,
  3182,
  2552,
  1483,
  2727,
  1119,
  1739,
  644,
  2457,
  349,
  418,
  329,
  3173,
  3254,
  817,
  1097,
  603,
  610,
  1322,
  2044,
  1864,
  384,
  2114,
  3193,
  1218,
  1994,
  2455,
  220,
  2142,
  1670,
  2144,
  1799,
  2051,
  794,
  1819,
  2475,
  2459,
  478,
  3221,
  3021,
  996,
  991,
  958,
  1869,
  1522,
  1628
];
var NTT_ZETAS_INV = [
  1701,
  1807,
  1460,
  2371,
  2338,
  2333,
  308,
  108,
  2851,
  870,
  854,
  1510,
  2535,
  1278,
  1530,
  1185,
  1659,
  1187,
  3109,
  874,
  1335,
  2111,
  136,
  1215,
  2945,
  1465,
  1285,
  2007,
  2719,
  2726,
  2232,
  2512,
  75,
  156,
  3e3,
  2911,
  2980,
  872,
  2685,
  1590,
  2210,
  602,
  1846,
  777,
  147,
  2170,
  2551,
  246,
  1676,
  1755,
  460,
  291,
  235,
  3152,
  2742,
  2907,
  3224,
  1779,
  2458,
  1251,
  2486,
  2774,
  2899,
  1103,
  1275,
  2652,
  1065,
  2881,
  725,
  1508,
  2368,
  398,
  951,
  247,
  1421,
  3222,
  2499,
  271,
  90,
  853,
  1860,
  3203,
  1162,
  1618,
  666,
  320,
  8,
  2813,
  1544,
  282,
  1838,
  1293,
  2314,
  552,
  2677,
  2106,
  1571,
  205,
  2918,
  1542,
  2721,
  2597,
  2312,
  681,
  130,
  1602,
  1871,
  829,
  2946,
  3065,
  1325,
  2756,
  1861,
  1474,
  1202,
  2367,
  3147,
  1752,
  2707,
  171,
  3127,
  3042,
  1907,
  1836,
  1517,
  359,
  758,
  1441
];

// node_modules/mlkem/esm/src/sha3/_u64.js
var U32_MASK642 = 0xffffffffn;
var _32n2 = 32n;
function fromBig2(n, le = false) {
  if (le) {
    return { h: Number(n & U32_MASK642), l: Number(n >> _32n2 & U32_MASK642) };
  }
  return {
    h: Number(n >> _32n2 & U32_MASK642) | 0,
    l: Number(n & U32_MASK642) | 0
  };
}
function split2(lst, le = false) {
  const len = lst.length;
  const Ah = new Uint32Array(len);
  const Al = new Uint32Array(len);
  for (let i = 0; i < len; i++) {
    const { h, l } = fromBig2(lst[i], le);
    [Ah[i], Al[i]] = [h, l];
  }
  return [Ah, Al];
}
var rotlSH2 = (h, l, s) => h << s | l >>> 32 - s;
var rotlSL2 = (h, l, s) => l << s | h >>> 32 - s;
var rotlBH2 = (h, l, s) => l << s - 32 | h >>> 64 - s;
var rotlBL2 = (h, l, s) => h << s - 32 | l >>> 64 - s;

// node_modules/mlkem/esm/src/sha3/utils.js
/*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */
function isBytes2(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function anumber2(n, title = "") {
  if (!Number.isSafeInteger(n) || n < 0) {
    const prefix = title && `"${title}" `;
    throw new Error(`${prefix}expected integer >0, got ${n}`);
  }
}
function abytes2(value, length, title = "") {
  const bytes = isBytes2(value);
  const len = value?.length;
  const needsLen = length !== void 0;
  if (!bytes || needsLen && len !== length) {
    const prefix = title && `"${title}" `;
    const ofLen = needsLen ? ` of length ${length}` : "";
    const got = bytes ? `length=${len}` : `type=${typeof value}`;
    throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
  }
  return value;
}
function aexists2(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("Hash instance has been destroyed");
  if (checkFinished && instance.finished) {
    throw new Error("Hash#digest() has already been called");
  }
}
function aoutput2(out, instance) {
  abytes2(out, void 0, "digestInto() output");
  const min = instance.outputLen;
  if (out.length < min) {
    throw new Error('"digestInto() output" expected to be of length >=' + min);
  }
}
function u322(arr) {
  return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean2(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
var isLE2 = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
function byteSwap(word) {
  return word << 24 & 4278190080 | word << 8 & 16711680 | word >>> 8 & 65280 | word >>> 24 & 255;
}
function byteSwap32(arr) {
  for (let i = 0; i < arr.length; i++) {
    arr[i] = byteSwap(arr[i]);
  }
  return arr;
}
var swap32IfBE2 = isLE2 ? (u) => u : byteSwap32;

// node_modules/mlkem/esm/src/sha3/sha3.js
var _0n2 = 0n;
var _1n2 = 1n;
var _2n2 = 2n;
var _7n2 = 7n;
var _256n2 = 256n;
var _0x71n2 = 0x71n;
var SHA3_PI = [];
var SHA3_ROTL = [];
var _SHA3_IOTA2 = [];
for (let round = 0, R = _1n2, x = 1, y = 0; round < 24; round++) {
  [x, y] = [y, (2 * x + 3 * y) % 5];
  SHA3_PI.push(2 * (5 * y + x));
  SHA3_ROTL.push((round + 1) * (round + 2) / 2 % 64);
  let t = _0n2;
  for (let j = 0; j < 7; j++) {
    R = (R << _1n2 ^ (R >> _7n2) * _0x71n2) % _256n2;
    if (R & _2n2)
      t ^= _1n2 << (_1n2 << BigInt(j)) - _1n2;
  }
  _SHA3_IOTA2.push(t);
}
var IOTAS2 = split2(_SHA3_IOTA2, true);
var SHA3_IOTA_H2 = IOTAS2[0];
var SHA3_IOTA_L2 = IOTAS2[1];
var rotlH = (h, l, s) => s > 32 ? rotlBH2(h, l, s) : rotlSH2(h, l, s);
var rotlL = (h, l, s) => s > 32 ? rotlBL2(h, l, s) : rotlSL2(h, l, s);
function keccakP(s, rounds = 24, B2) {
  if (!B2)
    B2 = new Uint32Array(10);
  for (let round = 24 - rounds; round < 24; round++) {
    for (let x = 0; x < 10; x++) {
      B2[x] = s[x] ^ s[x + 10] ^ s[x + 20] ^ s[x + 30] ^ s[x + 40];
    }
    {
      const Th2 = rotlH(B2[2], B2[3], 1) ^ B2[8];
      const Tl2 = rotlL(B2[2], B2[3], 1) ^ B2[9];
      s[0] ^= Th2;
      s[1] ^= Tl2;
      s[10] ^= Th2;
      s[11] ^= Tl2;
      s[20] ^= Th2;
      s[21] ^= Tl2;
      s[30] ^= Th2;
      s[31] ^= Tl2;
      s[40] ^= Th2;
      s[41] ^= Tl2;
    }
    {
      const Th2 = rotlH(B2[4], B2[5], 1) ^ B2[0];
      const Tl2 = rotlL(B2[4], B2[5], 1) ^ B2[1];
      s[2] ^= Th2;
      s[3] ^= Tl2;
      s[12] ^= Th2;
      s[13] ^= Tl2;
      s[22] ^= Th2;
      s[23] ^= Tl2;
      s[32] ^= Th2;
      s[33] ^= Tl2;
      s[42] ^= Th2;
      s[43] ^= Tl2;
    }
    {
      const Th2 = rotlH(B2[6], B2[7], 1) ^ B2[2];
      const Tl2 = rotlL(B2[6], B2[7], 1) ^ B2[3];
      s[4] ^= Th2;
      s[5] ^= Tl2;
      s[14] ^= Th2;
      s[15] ^= Tl2;
      s[24] ^= Th2;
      s[25] ^= Tl2;
      s[34] ^= Th2;
      s[35] ^= Tl2;
      s[44] ^= Th2;
      s[45] ^= Tl2;
    }
    {
      const Th2 = rotlH(B2[8], B2[9], 1) ^ B2[4];
      const Tl2 = rotlL(B2[8], B2[9], 1) ^ B2[5];
      s[6] ^= Th2;
      s[7] ^= Tl2;
      s[16] ^= Th2;
      s[17] ^= Tl2;
      s[26] ^= Th2;
      s[27] ^= Tl2;
      s[36] ^= Th2;
      s[37] ^= Tl2;
      s[46] ^= Th2;
      s[47] ^= Tl2;
    }
    {
      const Th2 = rotlH(B2[0], B2[1], 1) ^ B2[6];
      const Tl2 = rotlL(B2[0], B2[1], 1) ^ B2[7];
      s[8] ^= Th2;
      s[9] ^= Tl2;
      s[18] ^= Th2;
      s[19] ^= Tl2;
      s[28] ^= Th2;
      s[29] ^= Tl2;
      s[38] ^= Th2;
      s[39] ^= Tl2;
      s[48] ^= Th2;
      s[49] ^= Tl2;
    }
    let curH = s[2];
    let curL = s[3];
    let Th, Tl;
    Th = rotlSH2(curH, curL, 1);
    Tl = rotlSL2(curH, curL, 1);
    curH = s[20];
    curL = s[21];
    s[20] = Th;
    s[21] = Tl;
    Th = rotlSH2(curH, curL, 3);
    Tl = rotlSL2(curH, curL, 3);
    curH = s[14];
    curL = s[15];
    s[14] = Th;
    s[15] = Tl;
    Th = rotlSH2(curH, curL, 6);
    Tl = rotlSL2(curH, curL, 6);
    curH = s[22];
    curL = s[23];
    s[22] = Th;
    s[23] = Tl;
    Th = rotlSH2(curH, curL, 10);
    Tl = rotlSL2(curH, curL, 10);
    curH = s[34];
    curL = s[35];
    s[34] = Th;
    s[35] = Tl;
    Th = rotlSH2(curH, curL, 15);
    Tl = rotlSL2(curH, curL, 15);
    curH = s[36];
    curL = s[37];
    s[36] = Th;
    s[37] = Tl;
    Th = rotlSH2(curH, curL, 21);
    Tl = rotlSL2(curH, curL, 21);
    curH = s[6];
    curL = s[7];
    s[6] = Th;
    s[7] = Tl;
    Th = rotlSH2(curH, curL, 28);
    Tl = rotlSL2(curH, curL, 28);
    curH = s[10];
    curL = s[11];
    s[10] = Th;
    s[11] = Tl;
    Th = rotlBH2(curH, curL, 36);
    Tl = rotlBL2(curH, curL, 36);
    curH = s[32];
    curL = s[33];
    s[32] = Th;
    s[33] = Tl;
    Th = rotlBH2(curH, curL, 45);
    Tl = rotlBL2(curH, curL, 45);
    curH = s[16];
    curL = s[17];
    s[16] = Th;
    s[17] = Tl;
    Th = rotlBH2(curH, curL, 55);
    Tl = rotlBL2(curH, curL, 55);
    curH = s[42];
    curL = s[43];
    s[42] = Th;
    s[43] = Tl;
    Th = rotlSH2(curH, curL, 2);
    Tl = rotlSL2(curH, curL, 2);
    curH = s[48];
    curL = s[49];
    s[48] = Th;
    s[49] = Tl;
    Th = rotlSH2(curH, curL, 14);
    Tl = rotlSL2(curH, curL, 14);
    curH = s[8];
    curL = s[9];
    s[8] = Th;
    s[9] = Tl;
    Th = rotlSH2(curH, curL, 27);
    Tl = rotlSL2(curH, curL, 27);
    curH = s[30];
    curL = s[31];
    s[30] = Th;
    s[31] = Tl;
    Th = rotlBH2(curH, curL, 41);
    Tl = rotlBL2(curH, curL, 41);
    curH = s[46];
    curL = s[47];
    s[46] = Th;
    s[47] = Tl;
    Th = rotlBH2(curH, curL, 56);
    Tl = rotlBL2(curH, curL, 56);
    curH = s[38];
    curL = s[39];
    s[38] = Th;
    s[39] = Tl;
    Th = rotlSH2(curH, curL, 8);
    Tl = rotlSL2(curH, curL, 8);
    curH = s[26];
    curL = s[27];
    s[26] = Th;
    s[27] = Tl;
    Th = rotlSH2(curH, curL, 25);
    Tl = rotlSL2(curH, curL, 25);
    curH = s[24];
    curL = s[25];
    s[24] = Th;
    s[25] = Tl;
    Th = rotlBH2(curH, curL, 43);
    Tl = rotlBL2(curH, curL, 43);
    curH = s[4];
    curL = s[5];
    s[4] = Th;
    s[5] = Tl;
    Th = rotlBH2(curH, curL, 62);
    Tl = rotlBL2(curH, curL, 62);
    curH = s[40];
    curL = s[41];
    s[40] = Th;
    s[41] = Tl;
    Th = rotlSH2(curH, curL, 18);
    Tl = rotlSL2(curH, curL, 18);
    curH = s[28];
    curL = s[29];
    s[28] = Th;
    s[29] = Tl;
    Th = rotlBH2(curH, curL, 39);
    Tl = rotlBL2(curH, curL, 39);
    curH = s[44];
    curL = s[45];
    s[44] = Th;
    s[45] = Tl;
    Th = rotlBH2(curH, curL, 61);
    Tl = rotlBL2(curH, curL, 61);
    curH = s[18];
    curL = s[19];
    s[18] = Th;
    s[19] = Tl;
    Th = rotlSH2(curH, curL, 20);
    Tl = rotlSL2(curH, curL, 20);
    curH = s[12];
    curL = s[13];
    s[12] = Th;
    s[13] = Tl;
    Th = rotlBH2(curH, curL, 44);
    Tl = rotlBL2(curH, curL, 44);
    s[2] = Th;
    s[3] = Tl;
    for (let y = 0; y < 50; y += 10) {
      B2[0] = s[y];
      B2[1] = s[y + 1];
      B2[2] = s[y + 2];
      B2[3] = s[y + 3];
      B2[4] = s[y + 4];
      B2[5] = s[y + 5];
      B2[6] = s[y + 6];
      B2[7] = s[y + 7];
      B2[8] = s[y + 8];
      B2[9] = s[y + 9];
      s[y + 0] ^= ~B2[2] & B2[4];
      s[y + 1] ^= ~B2[3] & B2[5];
      s[y + 2] ^= ~B2[4] & B2[6];
      s[y + 3] ^= ~B2[5] & B2[7];
      s[y + 4] ^= ~B2[6] & B2[8];
      s[y + 5] ^= ~B2[7] & B2[9];
      s[y + 6] ^= ~B2[8] & B2[0];
      s[y + 7] ^= ~B2[9] & B2[1];
      s[y + 8] ^= ~B2[0] & B2[2];
      s[y + 9] ^= ~B2[1] & B2[3];
    }
    s[0] ^= SHA3_IOTA_H2[round];
    s[1] ^= SHA3_IOTA_L2[round];
  }
}
var Keccak = class _Keccak {
  // NOTE: we accept arguments in bytes instead of bits here.
  constructor(blockLen, suffix, outputLen, enableXOF = false, rounds = 24) {
    Object.defineProperty(this, "state", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "pos", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "posOut", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "finished", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: false
    });
    Object.defineProperty(this, "state32", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "destroyed", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: false
    });
    Object.defineProperty(this, "_B", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: new Uint32Array(10)
    });
    Object.defineProperty(this, "blockLen", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "suffix", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "outputLen", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "enableXOF", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: false
    });
    Object.defineProperty(this, "rounds", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    this.blockLen = blockLen;
    this.suffix = suffix;
    this.outputLen = outputLen;
    this.enableXOF = enableXOF;
    this.rounds = rounds;
    anumber2(outputLen, "outputLen");
    if (!(0 < blockLen && blockLen < 200)) {
      throw new Error("only keccak-f1600 function is supported");
    }
    this.state = new Uint8Array(200);
    this.state32 = u322(this.state);
  }
  clone() {
    return this._cloneInto();
  }
  /** Resets instance to initial (empty) state for reuse. */
  reset() {
    this.state.fill(0);
    this.pos = 0;
    this.posOut = 0;
    this.finished = false;
    this.destroyed = false;
  }
  keccak() {
    swap32IfBE2(this.state32);
    keccakP(this.state32, this.rounds, this._B);
    swap32IfBE2(this.state32);
    this.posOut = 0;
    this.pos = 0;
  }
  update(data) {
    aexists2(this);
    abytes2(data);
    return this.updateUnsafe(data);
  }
  /** Like update(), but skips validation. Caller must ensure valid state and input. */
  updateUnsafe(data) {
    const { blockLen, state } = this;
    const len = data.length;
    for (let pos = 0; pos < len; ) {
      const take = Math.min(blockLen - this.pos, len - pos);
      for (let i = 0; i < take; i++)
        state[this.pos++] ^= data[pos++];
      if (this.pos === blockLen)
        this.keccak();
    }
    return this;
  }
  finish() {
    if (this.finished)
      return;
    this.finished = true;
    const { state, suffix, pos, blockLen } = this;
    state[pos] ^= suffix;
    if ((suffix & 128) !== 0 && pos === blockLen - 1)
      this.keccak();
    state[blockLen - 1] ^= 128;
    this.keccak();
  }
  writeInto(out) {
    aexists2(this, false);
    abytes2(out);
    return this.writeIntoUnsafe(out);
  }
  /** Like writeInto(), but skips validation. Caller must ensure valid state and output. */
  writeIntoUnsafe(out) {
    this.finish();
    const bufferOut = this.state;
    const { blockLen } = this;
    for (let pos = 0, len = out.length; pos < len; ) {
      if (this.posOut >= blockLen)
        this.keccak();
      const take = Math.min(blockLen - this.posOut, len - pos);
      out.set(bufferOut.subarray(this.posOut, this.posOut + take), pos);
      this.posOut += take;
      pos += take;
    }
    return out;
  }
  xofInto(out) {
    if (!this.enableXOF) {
      throw new Error("XOF is not possible for this instance");
    }
    return this.writeInto(out);
  }
  xof(bytes) {
    anumber2(bytes);
    return this.xofInto(new Uint8Array(bytes));
  }
  digestInto(out) {
    aoutput2(out, this);
    if (this.finished)
      throw new Error("digest() was already called");
    this.writeInto(out);
    this.destroy();
    return out;
  }
  digest() {
    return this.digestInto(new Uint8Array(this.outputLen));
  }
  destroy() {
    this.destroyed = true;
    clean2(this.state);
  }
  _cloneInto(to) {
    const { blockLen, suffix, outputLen, rounds, enableXOF } = this;
    to ||= new _Keccak(blockLen, suffix, outputLen, enableXOF, rounds);
    to.state32.set(this.state32);
    to.pos = this.pos;
    to.posOut = this.posOut;
    to.finished = this.finished;
    to.rounds = rounds;
    to.suffix = suffix;
    to.outputLen = outputLen;
    to.enableXOF = enableXOF;
    to.destroyed = this.destroyed;
    return to;
  }
};

// node_modules/mlkem/esm/src/utils.js
function byte(n) {
  return n & 255;
}
function int16(n) {
  return n << 16 >> 16;
}
function uint16(n) {
  return n & 65535;
}
function constantTimeCompare(x, y) {
  if (x.length != y.length) {
    return 0;
  }
  let v = 0;
  for (let i = 0; i < x.length; i++) {
    v |= x[i] ^ y[i];
  }
  let z = ~v & 255;
  z &= z >> 4;
  z &= z >> 2;
  z &= z >> 1;
  return z & 1;
}
function equalUint8Array(x, y) {
  if (x.length != y.length) {
    return false;
  }
  for (let i = 0; i < x.length; i++) {
    if (x[i] !== y[i]) {
      return false;
    }
  }
  return true;
}
function byteopsLoad32(x, o = 0) {
  return (x[o] | x[o + 1] << 8 | x[o + 2] << 16 | x[o + 3] << 24) >>> 0;
}

// node_modules/mlkem/esm/src/mlKemBase.js
var INV_2_28 = 1 / 268435456;
var INV_2_32 = 1 / 4294967296;
var MlKemBase = class {
  /**
   * Creates a new instance of the MlKemBase class.
   */
  constructor() {
    Object.defineProperty(this, "_api", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_k", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_du", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_dv", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_eta1", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_eta2", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_skSize", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_pkSize", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_compressedUSize", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_compressedVSize", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 0
    });
    Object.defineProperty(this, "_poolG", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_poolH", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_poolKdf", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_poolXof", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_poolPrf1", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_poolPrf2", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_bufG", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: new Uint8Array(64)
    });
    Object.defineProperty(this, "_bufH", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: new Uint8Array(32)
    });
    Object.defineProperty(this, "_bufKdf", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: new Uint8Array(32)
    });
    Object.defineProperty(this, "_bufXof", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: new Uint8Array(672)
    });
    Object.defineProperty(this, "_bufXofBlock", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: new Uint8Array(168)
    });
    Object.defineProperty(this, "_bufPrf1", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_bufPrf2", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_nonceBuf", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: new Uint8Array(1)
    });
    Object.defineProperty(this, "_xofSeed", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: new Uint8Array(34)
    });
    Object.defineProperty(this, "_kBuf", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_matrixA", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_noiseVecs", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_polyVec", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_bufPkCheck", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
    Object.defineProperty(this, "_bufCt", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: void 0
    });
  }
  _initPool() {
    this._poolG = new Keccak(72, 6, 64);
    this._poolH = new Keccak(136, 6, 32);
    this._poolKdf = new Keccak(136, 31, 32, true);
    this._poolXof = new Keccak(168, 31, 672, true);
    const prf1Len = this._eta1 * N / 4;
    this._poolPrf1 = new Keccak(136, 31, prf1Len, true);
    this._bufPrf1 = new Uint8Array(prf1Len);
    const prf2Len = this._eta2 * N / 4;
    this._poolPrf2 = new Keccak(136, 31, prf2Len, true);
    this._bufPrf2 = new Uint8Array(prf2Len);
    this._kBuf = new Uint8Array([this._k]);
    this._matrixA = new Array(this._k);
    for (let i = 0; i < this._k; i++) {
      this._matrixA[i] = new Array(this._k);
      for (let j = 0; j < this._k; j++) {
        this._matrixA[i][j] = new Int16Array(N);
      }
    }
    const maxNoise = 2 * this._k + 1;
    this._noiseVecs = new Array(maxNoise);
    for (let i = 0; i < maxNoise; i++) {
      this._noiseVecs[i] = new Int16Array(N);
    }
    this._polyVec = new Array(this._k);
    for (let i = 0; i < this._k; i++) {
      this._polyVec[i] = new Int16Array(N);
    }
    this._bufPkCheck = new Uint8Array(384 * this._k);
    this._bufCt = new Uint8Array(this._compressedUSize + this._compressedVSize);
  }
  _zeroPool() {
    this._bufG.fill(0);
    this._bufH.fill(0);
    this._bufKdf.fill(0);
    this._bufXof.fill(0);
    this._bufXofBlock.fill(0);
    this._bufPrf1.fill(0);
    this._bufPrf2.fill(0);
    this._nonceBuf[0] = 0;
    this._xofSeed.fill(0);
    for (let i = 0; i < this._k; i++) {
      for (let j = 0; j < this._k; j++) {
        this._matrixA[i][j].fill(0);
      }
    }
    for (let i = 0; i < this._noiseVecs.length; i++) {
      this._noiseVecs[i].fill(0);
    }
    for (let i = 0; i < this._k; i++) {
      this._polyVec[i].fill(0);
    }
    this._bufPkCheck.fill(0);
    this._bufCt.fill(0);
    this._poolG.reset();
    this._poolH.reset();
    this._poolKdf.reset();
    this._poolXof.reset();
    this._poolPrf1.reset();
    this._poolPrf2.reset();
  }
  // Serialize polynomial into byte buffer at offset (eliminates intermediate Uint8Array(384))
  _polyToBytes(out, outOffset, a) {
    let t0, t1;
    for (let i = 0; i < N / 2; i++) {
      t0 = a[2 * i] - Q;
      t0 += t0 >> 31 & Q;
      t1 = a[2 * i + 1] - Q;
      t1 += t1 >> 31 & Q;
      out[outOffset + 3 * i + 0] = byte(t0);
      out[outOffset + 3 * i + 1] = byte(t0 >> 8) | byte(t1 << 4);
      out[outOffset + 3 * i + 2] = byte(t1 >> 4);
    }
  }
  // Deserialize bytes into polynomial (eliminates intermediate Int16Array(N))
  _polyFromBytes(out, a, aOffset) {
    for (let i = 0; i < N / 2; i++) {
      out[2 * i] = int16((uint16(a[aOffset + 3 * i + 0]) >> 0 | uint16(a[aOffset + 3 * i + 1]) << 8) & 4095);
      out[2 * i + 1] = int16((uint16(a[aOffset + 3 * i + 1]) >> 4 | uint16(a[aOffset + 3 * i + 2]) << 4) & 4095);
    }
  }
  // Hash G: SHA3-512
  _g(a, b) {
    this._poolG.reset();
    this._poolG.updateUnsafe(a);
    if (b !== void 0)
      this._poolG.updateUnsafe(b);
    this._poolG.writeIntoUnsafe(this._bufG);
    return [this._bufG.subarray(0, 32), this._bufG.subarray(32, 64)];
  }
  // Hash H: SHA3-256
  _h(msg) {
    this._poolH.reset();
    this._poolH.updateUnsafe(msg).writeIntoUnsafe(this._bufH);
    return this._bufH;
  }
  // KDF: SHAKE256(dkLen=32)
  _kdf(a, b) {
    this._poolKdf.reset();
    this._poolKdf.updateUnsafe(a);
    if (b !== void 0)
      this._poolKdf.updateUnsafe(b);
    this._poolKdf.writeIntoUnsafe(this._bufKdf);
    return this._bufKdf;
  }
  // XOF: SHAKE128(dkLen=672)
  _xof(seed) {
    this._poolXof.reset();
    this._poolXof.updateUnsafe(seed).writeIntoUnsafe(this._bufXof);
    return this._bufXof;
  }
  // PRF for eta1 noise sampling: SHAKE256(dkLen=eta1*N/4)
  _prf1(sigma, nonce) {
    this._nonceBuf[0] = nonce;
    this._poolPrf1.reset();
    this._poolPrf1.updateUnsafe(sigma).updateUnsafe(this._nonceBuf).writeIntoUnsafe(this._bufPrf1);
    return this._bufPrf1;
  }
  // PRF for eta2 noise sampling: SHAKE256(dkLen=eta2*N/4)
  _prf2(sigma, nonce) {
    this._nonceBuf[0] = nonce;
    this._poolPrf2.reset();
    this._poolPrf2.updateUnsafe(sigma).updateUnsafe(this._nonceBuf).writeIntoUnsafe(this._bufPrf2);
    return this._bufPrf2;
  }
  _generateKeyPairCore() {
    const rnd = new Uint8Array(64);
    try {
      this._api.getRandomValues(rnd);
      return this._deriveKeyPair(rnd);
    } finally {
      rnd.fill(0);
      this._zeroPool();
    }
  }
  _deriveKeyPairCore(seed) {
    try {
      if (seed.byteLength !== 64) {
        throw new Error("seed must be 64 bytes in length");
      }
      return this._deriveKeyPair(seed);
    } finally {
      this._zeroPool();
    }
  }
  _encapCore(pk, seed) {
    let randomSeed;
    try {
      if (pk.length !== 384 * this._k + 32) {
        throw new Error("invalid encapsulation key");
      }
      if (seed == void 0) {
        randomSeed = new Uint8Array(32);
        this._api.getRandomValues(randomSeed);
      }
      const m = seed ?? randomSeed;
      if (m.byteLength !== 32) {
        throw new Error("seed must be 32 bytes in length");
      }
      const [k, r] = this._g(m, this._h(pk));
      this._encap(pk, m, r);
      return [this._bufCt.slice(), k.slice()];
    } finally {
      randomSeed?.fill(0);
      this._zeroPool();
    }
  }
  _decapCore(ct, sk) {
    let m2;
    try {
      if (ct.byteLength !== this._compressedUSize + this._compressedVSize) {
        throw new Error("Invalid ct size");
      }
      if (sk.length !== 768 * this._k + 96) {
        throw new Error("Invalid decapsulation key");
      }
      const sk2 = sk.subarray(0, this._skSize);
      const pk = sk.subarray(this._skSize, this._skSize + this._pkSize);
      const hpk = sk.subarray(this._skSize + this._pkSize, this._skSize + this._pkSize + 32);
      const z = sk.subarray(this._skSize + this._pkSize + 32, this._skSize + this._pkSize + 64);
      if (constantTimeCompare(this._h(pk), hpk) !== 1) {
        throw new Error("Invalid decapsulation key");
      }
      m2 = this._decap(ct, sk2);
      const [k2, r2] = this._g(m2, hpk);
      const kBar = this._kdf(z, ct);
      this._encap(pk, m2, r2);
      const mask = -constantTimeCompare(ct, this._bufCt);
      const ss = new Uint8Array(32);
      for (let i = 0; i < 32; i++) {
        ss[i] = kBar[i] ^ (kBar[i] ^ k2[i]) & mask;
      }
      return ss;
    } finally {
      m2?.fill(0);
      this._zeroPool();
    }
  }
  /**
   * Sets up the MlKemBase instance by binding the Web Crypto API.
   * If the API is already bound, this method does nothing.
   * @returns {Promise<void>} A promise that resolves when the setup is complete.
   */
  // deno-lint-ignore require-await
  async _setup() {
    if (this._api !== void 0) {
      return;
    }
    if (globalThis.crypto === void 0) {
      throw new Error("Web Crypto API is not available");
    }
    this._api = globalThis.crypto;
  }
  /**
   * Derives a key pair from a given seed.
   *
   * @param seed - The seed used for key derivation.
   * @returns An array containing the public key and secret key.
   */
  _deriveKeyPair(seed) {
    const cpaSeed = seed.subarray(0, 32);
    const z = seed.subarray(32, 64);
    const sk = new Uint8Array(this._skSize + this._pkSize + 64);
    try {
      const pk = this._deriveCpaKeyPair(cpaSeed, sk.subarray(0, this._skSize));
      const pkh = this._h(pk);
      sk.set(pk, this._skSize);
      sk.set(pkh, this._skSize + this._pkSize);
      sk.set(z, this._skSize + this._pkSize + 32);
      return [pk, sk];
    } catch (e) {
      sk.fill(0);
      throw e;
    }
  }
  // indcpaKeyGen generates public and private keys for the CPA-secure
  // public-key encryption scheme underlying ML-KEM.
  /**
   * Derives a CPA key pair using the provided CPA seed.
   *
   * @param cpaSeed - The CPA seed used for key derivation.
   * @param privKey - The destination for the serialized CPA private key.
   * @returns The public key.
   */
  _deriveCpaKeyPair(cpaSeed, privKey) {
    const [publicSeed, noiseSeed] = this._g(cpaSeed, this._kBuf);
    const a = this._sampleMatrix(publicSeed, false);
    const s = this._sampleNoise1(noiseSeed, 0, this._k);
    const e = this._sampleNoise1(noiseSeed, this._k, this._k);
    for (let i = 0; i < this._k; i++) {
      s[i] = ntt(s[i]);
      s[i] = reduce(s[i]);
      e[i] = ntt(e[i]);
    }
    const pk = new Array(this._k);
    for (let i = 0; i < this._k; i++) {
      pk[i] = polyToMont(multiply(a[i], s));
      pk[i] = add2(pk[i], e[i]);
      pk[i] = reduce(pk[i]);
    }
    const pubKey = new Uint8Array(this._pkSize);
    for (let i = 0; i < this._k; i++) {
      this._polyToBytes(pubKey, i * 384, pk[i]);
    }
    pubKey.set(publicSeed, this._skSize);
    for (let i = 0; i < this._k; i++) {
      this._polyToBytes(privKey, i * 384, s[i]);
    }
    return pubKey;
  }
  // _encap is the encapsulation function of the CPA-secure
  // public-key encryption scheme underlying ML-KEM.
  /**
   * Encapsulates a message using the ML-KEM encryption scheme.
   *
   * @param pk - The public key.
   * @param msg - The message to be encapsulated.
   * @param seed - The seed used for generating random values.
   * @returns The encapsulated message as a Uint8Array.
   */
  _encap(pk, msg, seed) {
    const tHat = this._polyVec;
    const pkCheck = this._bufPkCheck;
    for (let i = 0; i < this._k; i++) {
      this._polyFromBytes(tHat[i], pk, i * 384);
      this._polyToBytes(pkCheck, i * 384, tHat[i]);
    }
    if (!equalUint8Array(pk.subarray(0, pkCheck.length), pkCheck)) {
      throw new Error("invalid encapsulation key");
    }
    const rho = pk.subarray(this._skSize);
    const a = this._sampleMatrix(rho, true);
    const r = this._sampleNoise1(seed, 0, this._k);
    const e1 = this._sampleNoise2(seed, this._k, this._k);
    const e2 = this._sampleNoise2(seed, this._k * 2, 1)[0];
    for (let i = 0; i < this._k; i++) {
      r[i] = ntt(r[i]);
      r[i] = reduce(r[i]);
    }
    const u = new Array(this._k);
    for (let i = 0; i < this._k; i++) {
      u[i] = multiply(a[i], r);
      u[i] = nttInverse(u[i]);
      u[i] = add2(u[i], e1[i]);
      u[i] = reduce(u[i]);
    }
    let v = multiply(tHat, r);
    v = nttInverse(v);
    v = add2(v, e2);
    const m = polyFromMsg(msg);
    try {
      v = add2(v, m);
    } finally {
      m.fill(0);
    }
    v = reduce(v);
    this._compressU(this._bufCt.subarray(0, this._compressedUSize), u);
    this._compressV(this._bufCt.subarray(this._compressedUSize), v);
    return this._bufCt;
  }
  // indcpaDecrypt is the decryption function of the CPA-secure
  // public-key encryption scheme underlying ML-KEM.
  /**
   * Decapsulates the ciphertext using the provided secret key.
   *
   * @param ct - The ciphertext to be decapsulated.
   * @param sk - The secret key used for decapsulation.
   * @returns The decapsulated message as a Uint8Array.
   */
  _decap(ct, sk) {
    const u = this._decompressU(ct.subarray(0, this._compressedUSize));
    const v = this._decompressV(ct.subarray(this._compressedUSize));
    try {
      const privateKeyPolyvec = this._polyvecFromBytes(sk);
      for (let i = 0; i < this._k; i++) {
        u[i] = ntt(u[i]);
      }
      let mp = multiply(privateKeyPolyvec, u);
      mp = nttInverse(mp);
      mp = subtract(v, mp);
      mp = reduce(mp);
      return polyToMsg(mp);
    } finally {
      for (let i = 0; i < this._k; i++) {
        u[i].fill(0);
      }
      v.fill(0);
    }
  }
  // generateMatrixA deterministically generates a matrix `A` (or the transpose of `A`)
  // from a seed. Entries of the matrix are polynomials that look uniformly random.
  // Performs rejection sampling on the output of an extendable-output function (XOF).
  /**
   * Generates a sample matrix based on the provided seed and transposition flag.
   *
   * @param seed - The seed used for generating the matrix.
   * @param transposed - A flag indicating whether the matrix should be transposed or not.
   * @returns The generated sample matrix.
   */
  _sampleMatrix(seed, transposed) {
    const a = this._matrixA;
    this._xofSeed.set(seed);
    for (let ctr = 0, i = 0; i < this._k; i++) {
      for (let j = 0; j < this._k; j++) {
        if (transposed) {
          this._xofSeed[seed.length] = i;
          this._xofSeed[seed.length + 1] = j;
        } else {
          this._xofSeed[seed.length] = j;
          this._xofSeed[seed.length + 1] = i;
        }
        const output = this._xof(this._xofSeed);
        ctr = indcpaRejUniform(a[i][j], 0, output.subarray(0, 504), 504, N);
        if (ctr < N) {
          ctr += indcpaRejUniform(a[i][j], ctr, output.subarray(504, 672), 168, N - ctr);
          while (ctr < N) {
            this._poolXof.writeIntoUnsafe(this._bufXofBlock);
            ctr += indcpaRejUniform(a[i][j], ctr, this._bufXofBlock, 168, N - ctr);
          }
        }
      }
    }
    return a;
  }
  /**
   * Generates a 2D array of noise samples.
   *
   * @param sigma - The noise parameter.
   * @param offset - The offset value.
   * @param size - The size of the array.
   * @returns The generated 2D array of noise samples.
   */
  _sampleNoise1(sigma, offset, size) {
    const r = new Array(size);
    for (let i = 0; i < size; i++) {
      r[i] = this._noiseVecs[offset + i];
      byteopsCbd(r[i], this._prf1(sigma, offset + i), this._eta1);
    }
    return r;
  }
  /**
   * Generates a 2-dimensional array of noise samples.
   *
   * @param sigma - The noise parameter.
   * @param offset - The offset value.
   * @param size - The size of the array.
   * @returns The generated 2-dimensional array of noise samples.
   */
  _sampleNoise2(sigma, offset, size) {
    const r = new Array(size);
    for (let i = 0; i < size; i++) {
      r[i] = this._noiseVecs[offset + i];
      byteopsCbd(r[i], this._prf2(sigma, offset + i), this._eta2);
    }
    return r;
  }
  // polyvecFromBytes deserializes a vector of polynomials.
  /**
   * Converts a Uint8Array to a 2D array of numbers representing a polynomial vector.
   * Each element in the resulting array represents a polynomial.
   * @param a The Uint8Array to convert.
   * @returns The 2D array of numbers representing the polynomial vector.
   */
  _polyvecFromBytes(a) {
    const r = this._polyVec;
    for (let i = 0; i < this._k; i++) {
      this._polyFromBytes(r[i], a, i * 384);
    }
    return r;
  }
  // compressU lossily compresses and serializes a vector of polynomials.
  /**
   * Compresses the given array of coefficients into a Uint8Array.
   *
   * @param r - The output Uint8Array.
   * @param u - The array of coefficients.
   * @returns The compressed Uint8Array.
   */
  _compressU(r, u) {
    const t = new Array(4);
    for (let rr = 0, i = 0; i < this._k; i++) {
      for (let j = 0; j < N / 4; j++) {
        for (let k = 0; k < 4; k++) {
          t[k] = Math.floor(((u[i][4 * j + k] << 10) + 1665) * 1290167 * INV_2_32) & 1023;
        }
        r[rr++] = byte(t[0] >> 0);
        r[rr++] = byte(t[0] >> 8 | t[1] << 2);
        r[rr++] = byte(t[1] >> 6 | t[2] << 4);
        r[rr++] = byte(t[2] >> 4 | t[3] << 6);
        r[rr++] = byte(t[3] >> 2);
      }
    }
    return r;
  }
  // compressV lossily compresses and subsequently serializes a polynomial.
  /**
   * Compresses the given array of numbers into a Uint8Array.
   *
   * @param r - The Uint8Array to store the compressed values.
   * @param v - The array of numbers to compress.
   * @returns The compressed Uint8Array.
   */
  _compressV(r, v) {
    const t = new Uint8Array(8);
    for (let rr = 0, i = 0; i < N / 8; i++) {
      for (let j = 0; j < 8; j++) {
        t[j] = Math.floor(((v[8 * i + j] << 4) + 1665) * 80635 * INV_2_28) & 15;
      }
      r[rr++] = t[0] | t[1] << 4;
      r[rr++] = t[2] | t[3] << 4;
      r[rr++] = t[4] | t[5] << 4;
      r[rr++] = t[6] | t[7] << 4;
    }
    return r;
  }
  // decompressU de-serializes and decompresses a vector of polynomials and
  // represents the approximate inverse of compress1. Since compression is lossy,
  // the results of decompression will may not match the original vector of polynomials.
  /**
   * Decompresses a Uint8Array into a two-dimensional array of numbers.
   *
   * @param a The Uint8Array to decompress.
   * @returns The decompressed two-dimensional array.
   */
  _decompressU(a) {
    const r = new Array(this._k);
    for (let i = 0; i < this._k; i++) {
      r[i] = new Int16Array(N);
    }
    const t = new Array(4);
    for (let aa = 0, i = 0; i < this._k; i++) {
      for (let j = 0; j < N / 4; j++) {
        t[0] = uint16(a[aa + 0]) >> 0 | uint16(a[aa + 1]) << 8;
        t[1] = uint16(a[aa + 1]) >> 2 | uint16(a[aa + 2]) << 6;
        t[2] = uint16(a[aa + 2]) >> 4 | uint16(a[aa + 3]) << 4;
        t[3] = uint16(a[aa + 3]) >> 6 | uint16(a[aa + 4]) << 2;
        aa = aa + 5;
        for (let k = 0; k < 4; k++) {
          r[i][4 * j + k] = int16((t[k] & 1023) * Q + 512 >> 10);
        }
      }
    }
    return r;
  }
  // decompressV de-serializes and subsequently decompresses a polynomial,
  // representing the approximate inverse of compress2.
  // Note that compression is lossy, and thus decompression will not match the
  // original input.
  /**
   * Decompresses a Uint8Array into an array of numbers.
   *
   * @param a - The Uint8Array to decompress.
   * @returns An array of numbers.
   */
  _decompressV(a) {
    const r = new Int16Array(N);
    for (let aa = 0, i = 0; i < N / 2; i++, aa++) {
      r[2 * i + 0] = int16((a[aa] & 15) * Q + 8 >> 4);
      r[2 * i + 1] = int16((a[aa] >> 4) * Q + 8 >> 4);
    }
    return r;
  }
};
function polyToMsg(a) {
  const msg = new Uint8Array(32);
  let t, v;
  for (let i = 0; i < N / 8; i++) {
    for (let j = 0; j < 8; j++) {
      v = a[8 * i + j] - Q;
      v += v >> 31 & Q;
      t = Math.imul((v << 1) + 1665, 80635) >>> 28 & 1;
      msg[i] |= byte(t << j);
    }
  }
  return msg;
}
function polyFromMsg(msg) {
  const r = new Int16Array(N);
  let mask;
  for (let i = 0; i < N / 8; i++) {
    for (let j = 0; j < 8; j++) {
      mask = -1 * int16(msg[i] >> j & 1);
      r[8 * i + j] = mask & int16((Q + 1) / 2);
    }
  }
  return r;
}
function indcpaRejUniform(out, outOffset, buf, bufl, len) {
  let ctr = 0;
  let val0, val1;
  for (let pos = 0; ctr < len && pos + 3 <= bufl; ) {
    val0 = (uint16(buf[pos] >> 0) | uint16(buf[pos + 1]) << 8) & 4095;
    val1 = (uint16(buf[pos + 1] >> 4) | uint16(buf[pos + 2]) << 4) & 4095;
    pos = pos + 3;
    if (val0 < Q) {
      out[outOffset + ctr] = val0;
      ctr = ctr + 1;
    }
    if (ctr < len && val1 < Q) {
      out[outOffset + ctr] = val1;
      ctr = ctr + 1;
    }
  }
  return ctr;
}
function byteopsCbd(out, buf, eta) {
  let t, d;
  let a, b;
  for (let i = 0; i < N / 8; i++) {
    t = byteopsLoad32(buf, 4 * i);
    d = t & 1431655765;
    d = d + (t >> 1 & 1431655765);
    for (let j = 0; j < 8; j++) {
      a = int16(d >> 4 * j + 0 & 3);
      b = int16(d >> 4 * j + eta & 3);
      out[8 * i + j] = a - b;
    }
  }
}
function ntt(r) {
  for (let j = 0, k = 1, l = 128; l >= 2; l >>= 1) {
    for (let start = 0; start < 256; start = j + l) {
      const zeta = NTT_ZETAS[k];
      k = k + 1;
      for (j = start; j < start + l; j++) {
        const t = nttFqMul(zeta, r[j + l]);
        r[j + l] = r[j] - t;
        r[j] = r[j] + t;
      }
    }
  }
  return r;
}
function nttFqMul(a, b) {
  const ab = a * b;
  const u = Math.imul(ab, Q_INV) << 16 >> 16;
  return ab - u * Q >> 16;
}
function reduce(r) {
  for (let i = 0; i < N; i++) {
    r[i] = barrett(r[i]);
  }
  return r;
}
var BARRETT_V = ((1 << 24) + Q / 2) / Q;
function barrett(a) {
  let t = BARRETT_V * a >> 24;
  t = t * Q;
  t = a - t;
  return t + (t >> 31 & Q);
}
function polyToMont(r) {
  const f = 1353;
  for (let i = 0; i < N; i++) {
    const a = r[i] * f;
    const u = Math.imul(a, Q_INV) << 16 >> 16;
    r[i] = a - u * Q >> 16;
  }
  return r;
}
function multiply(a, b) {
  let r = polyBaseMulMontgomery(a[0], b[0]);
  let t;
  for (let i = 1; i < a.length; i++) {
    t = polyBaseMulMontgomery(a[i], b[i]);
    r = add2(r, t);
  }
  return reduce(r);
}
function polyBaseMulMontgomery(a, b) {
  for (let i = 0; i < N / 4; i++) {
    const idx = 4 * i;
    const a0 = a[idx], a1 = a[idx + 1], a2 = a[idx + 2], a3 = a[idx + 3];
    const b0 = b[idx], b1 = b[idx + 1], b2 = b[idx + 2], b3 = b[idx + 3];
    const zeta = NTT_ZETAS[64 + i];
    a[idx] = nttFqMul(nttFqMul(a1, b1), zeta) + nttFqMul(a0, b0);
    a[idx + 1] = nttFqMul(a0, b1) + nttFqMul(a1, b0);
    a[idx + 2] = nttFqMul(nttFqMul(a3, b3), -zeta) + nttFqMul(a2, b2);
    a[idx + 3] = nttFqMul(a2, b3) + nttFqMul(a3, b2);
  }
  return a;
}
function add2(a, b) {
  for (let i = 0; i < N; i++) {
    a[i] += b[i];
  }
  return a;
}
function subtract(a, b) {
  for (let i = 0; i < N; i++) {
    a[i] -= b[i];
  }
  return a;
}
function nttInverse(r) {
  let j = 0;
  for (let k = 0, l = 2; l <= 128; l <<= 1) {
    for (let start = 0; start < 256; start = j + l) {
      const zeta = NTT_ZETAS_INV[k];
      k = k + 1;
      for (j = start; j < start + l; j++) {
        const t = r[j];
        r[j] = barrett(t + r[j + l]);
        r[j + l] = t - r[j + l];
        r[j + l] = nttFqMul(zeta, r[j + l]);
      }
    }
  }
  for (j = 0; j < 256; j++) {
    r[j] = nttFqMul(r[j], NTT_ZETAS_INV[127]);
  }
  return r;
}

// node_modules/mlkem/esm/src/mlKem768.js
var MlKem768 = class extends MlKemBase {
  constructor() {
    super();
    Object.defineProperty(this, "_k", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 3
    });
    Object.defineProperty(this, "_du", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 10
    });
    Object.defineProperty(this, "_dv", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 4
    });
    Object.defineProperty(this, "_eta1", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 2
    });
    Object.defineProperty(this, "_eta2", {
      enumerable: true,
      configurable: true,
      writable: true,
      value: 2
    });
    this._skSize = 12 * this._k * N / 8;
    this._pkSize = this._skSize + 32;
    this._compressedUSize = this._k * this._du * N / 8;
    this._compressedVSize = this._dv * N / 8;
    this._initPool();
  }
  /**
   * Generates a keypair [publicKey, privateKey].
   *
   * If an error occurred, throws {@link MlKemError}.
   *
   * @returns A keypair [publicKey, privateKey].
   * @throws {@link MlKemError}
   */
  async generateKeyPair() {
    await this._setup();
    try {
      return this._generateKeyPairCore();
    } catch (e) {
      throw new MlKemError(e);
    }
  }
  /**
   * Derives a keypair [publicKey, privateKey] deterministically from a 64-octet seed.
   *
   * If an error occurred, throws {@link MlKemError}.
   *
   * @param seed A 64-octet seed for the deterministic key generation.
   * @returns A keypair [publicKey, privateKey].
   * @throws {@link MlKemError}
   */
  async deriveKeyPair(seed) {
    await this._setup();
    try {
      return this._deriveKeyPairCore(seed);
    } catch (e) {
      throw new MlKemError(e);
    }
  }
  /**
   * Generates a ciphertext for the public key and a shared secret.
   *
   * If an error occurred, throws {@link MlKemError}.
   *
   * @param pk A public key.
   * @param seed An optional 32-octet seed for the deterministic shared secret generation.
   * @returns A ciphertext (the encapsulation of the shared secret) and a shared secret.
   * @throws {@link MlKemError}
   */
  async encap(pk, seed) {
    await this._setup();
    try {
      return this._encapCore(pk, seed);
    } catch (e) {
      throw new MlKemError(e);
    }
  }
  /**
   * Generates a shared secret from the encapsulated ciphertext and the private key.
   *
   * If an error occurred, throws {@link MlKemError}.
   *
   * @param ct A ciphertext generated by {@link encap}.
   * @param sk A private key.
   * @returns A shared secret.
   * @throws {@link MlKemError}
   */
  async decap(ct, sk) {
    await this._setup();
    try {
      return this._decapCore(ct, sk);
    } catch (e) {
      throw new MlKemError(e);
    }
  }
};

// node_modules/mlkem/esm/src/mlKem1024Base.js
var INV_2_27 = 1 / 134217728;
var INV_2_31 = 1 / 2147483648;

// hpke/packages/ml-kem/src/mlKem.ts
var HAS_SHARED_ARRAY_BUFFER = typeof SharedArrayBuffer !== "undefined";
function snapshot(input) {
  const buffer = toArrayBuffer(input);
  return new Uint8Array(buffer === input ? buffer.slice(0) : buffer);
}
var MlKemBase2 = class {
  id = 0;
  name = "";
  secretSize = 0;
  encSize = 0;
  publicKeySize = 0;
  privateKeySize = 0;
  auth = false;
  _prim = void 0;
  _api = void 0;
  constructor() {
  }
  async serializePublicKey(key) {
    try {
      return await this._serializePublicKey(key);
    } catch (e) {
      throw new SerializeError(e);
    }
  }
  async deserializePublicKey(key) {
    try {
      return await this._deserializePublicKey(toArrayBuffer(key));
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  async serializePrivateKey(key) {
    try {
      return await this._serializePrivateKey(key);
    } catch (e) {
      throw new SerializeError(e);
    }
  }
  async deserializePrivateKey(key) {
    try {
      return await this._deserializePrivateKey(toArrayBuffer(key));
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  async generateKeyPair() {
    await this._setup();
    const seed = new Uint8Array(this.privateKeySize);
    try {
      try {
        this._api.getRandomValues(seed);
      } catch (e) {
        throw new NotSupportedError(e);
      }
      try {
        return await this._deriveFromSeed(seed);
      } catch (e) {
        throw new DeriveKeyPairError(e);
      }
    } finally {
      seed.fill(0);
    }
  }
  async deriveKeyPair(ikm) {
    let seed;
    try {
      seed = snapshot(ikm);
      return await this._deriveFromSeed(seed);
    } catch (e) {
      throw new DeriveKeyPairError(e);
    } finally {
      seed?.fill(0);
    }
  }
  async _deriveFromSeed(seed) {
    const [pk, expandedKey] = await this._prim.deriveKeyPair(seed);
    try {
      const publicKey = await this.deserializePublicKey(pk);
      const privateKey = await this.deserializePrivateKey(seed);
      return { privateKey, publicKey };
    } finally {
      expandedKey.fill(0);
    }
  }
  async importKey(format, key, isPublic = true) {
    await this._setup();
    try {
      let ret;
      if (format === "jwk") {
        if (key instanceof ArrayBuffer || key instanceof Uint8Array) {
          throw new Error("Invalid jwk key format");
        }
        ret = await this._importJWK(key, isPublic);
      } else {
        if (key instanceof ArrayBuffer) {
          ret = new Uint8Array(key);
        } else if (key instanceof Uint8Array) {
          ret = key;
        } else {
          throw new Error("Invalid key format");
        }
      }
      if (isPublic && ret.byteLength !== this.publicKeySize) {
        throw new Error("Invalid length of the key");
      }
      if (!isPublic && ret.byteLength !== this.privateKeySize) {
        throw new Error("Invalid length of the key");
      }
      return new XCryptoKey(
        this.name,
        ret,
        isPublic ? "public" : "private",
        isPublic ? [] : KEM_USAGES
      );
    } catch (e) {
      throw new DeserializeError(e);
    }
  }
  /**
   * @throws {NotSupportedError} if `senderKey` is provided.
   */
  async encap(params) {
    if (params.senderKey !== void 0) {
      throw new NotSupportedError(
        "Auth and AuthPSK modes are not supported by this KEM"
      );
    }
    const provided = params.ekm;
    if (provided !== void 0 && (isCryptoKeyPair(provided) || !(provided instanceof ArrayBuffer) && !(HAS_SHARED_ARRAY_BUFFER && provided instanceof SharedArrayBuffer) && !ArrayBuffer.isView(provided))) {
      throw new InvalidParamError("ekm must be 32 bytes in length");
    }
    let ekm = provided === void 0 ? void 0 : snapshot(provided);
    try {
      const pk = new Uint8Array(
        await this.serializePublicKey(params.recipientPublicKey)
      );
      if (pk.byteLength !== this.publicKeySize) {
        throw new InvalidParamError("Invalid length of recipientKey");
      }
      try {
        if (ekm === void 0) {
          await this._setup();
          ekm = new Uint8Array(32);
          this._api.getRandomValues(ekm);
        }
        const [ct, ss] = await this._prim.encap(pk, ekm);
        try {
          return {
            sharedSecret: ss.slice().buffer,
            enc: ct.buffer
          };
        } finally {
          ss.fill(0);
        }
      } catch (e) {
        throw new EncapError(e);
      }
    } finally {
      ekm?.fill(0);
    }
  }
  /**
   * @throws {NotSupportedError} if `senderPublicKey` is provided.
   */
  async decap(params) {
    if (params.senderPublicKey !== void 0) {
      throw new NotSupportedError(
        "Auth and AuthPSK modes are not supported by this KEM"
      );
    }
    const enc = toArrayBuffer(params.enc);
    const rSk = isCryptoKeyPair(params.recipientKey) ? params.recipientKey.privateKey : params.recipientKey;
    if (enc.byteLength !== this.encSize) {
      throw new InvalidParamError("Invalid length of enc");
    }
    const ct = new Uint8Array(enc);
    const sk = new Uint8Array(await this.serializePrivateKey(rSk));
    if (sk.byteLength !== this.privateKeySize) {
      throw new InvalidParamError("Invalid length of recipientKey");
    }
    try {
      const [_, expandedKey] = await this._prim.deriveKeyPair(sk);
      let ss;
      try {
        ss = await this._prim.decap(ct, expandedKey);
        return ss.slice().buffer;
      } finally {
        expandedKey.fill(0);
        ss?.fill(0);
      }
    } catch (e) {
      throw new DecapError(e);
    }
  }
  async _setup() {
    if (this._api !== void 0) {
      return;
    }
    this._api = await loadCrypto();
  }
  _serializePublicKey(k) {
    return new Promise((resolve, reject) => {
      if (k.type !== "public") {
        reject(new Error("Not public key"));
      }
      if (k.algorithm.name !== this.name) {
        reject(new Error(`Invalid algorithm name: ${k.algorithm.name}`));
      }
      if (k.key.byteLength !== this.publicKeySize) {
        reject(new Error(`Invalid key length: ${k.key.byteLength}`));
      }
      resolve(k.key.buffer);
    });
  }
  _deserializePublicKey(k) {
    return new Promise((resolve, reject) => {
      if (k.byteLength !== this.publicKeySize) {
        reject(new Error(`Invalid key length: ${k.byteLength}`));
      }
      resolve(new XCryptoKey(this.name, new Uint8Array(k), "public"));
    });
  }
  _serializePrivateKey(k) {
    return new Promise((resolve, reject) => {
      if (k.type !== "private") {
        reject(new Error("Not private key"));
      }
      if (k.algorithm.name !== this.name) {
        reject(new Error(`Invalid algorithm name: ${k.algorithm.name}`));
      }
      if (k.key.byteLength !== this.privateKeySize) {
        reject(new Error(`Invalid key length: ${k.key.byteLength}`));
      }
      resolve(k.key.buffer);
    });
  }
  _deserializePrivateKey(k) {
    return new Promise((resolve, reject) => {
      if (k.byteLength !== this.privateKeySize) {
        reject(new Error(`Invalid key length: ${k.byteLength}`));
      }
      resolve(
        new XCryptoKey(this.name, new Uint8Array(k), "private", ["deriveBits"])
      );
    });
  }
  _importJWK(key, isPublic) {
    return new Promise((resolve, reject) => {
      if (typeof key.kty === "undefined" || key.kty !== "AKP") {
        reject(new Error(`Invalid kty: ${key.kty}`));
      }
      if (typeof key.alg === "undefined" || key.alg !== this.name) {
        reject(new Error(`Invalid alg: ${key.alg}`));
      }
      if (!isPublic) {
        if (typeof key.priv === "undefined") {
          reject(new Error("Invalid key: `priv` not found"));
        }
        if (typeof key.key_ops !== "undefined" && (key.key_ops.length !== 1 || key.key_ops[0] !== "deriveBits")) {
          reject(new Error("Invalid key: `key_ops` should be ['deriveBits']"));
        }
        resolve(base64UrlToBytes(key.priv));
      }
      if (typeof key.priv !== "undefined") {
        reject(new Error("Invalid key: `priv` should not be set"));
      }
      if (typeof key.pub === "undefined") {
        reject(new Error("Invalid key: `pub` not found"));
      }
      if (typeof key.key_ops !== "undefined" && key.key_ops.length > 0) {
        reject(new Error("Invalid key: `key_ops` should not be set"));
      }
      resolve(base64UrlToBytes(key.pub));
    });
  }
};
var MlKem7682 = class extends MlKemBase2 {
  id = 65;
  // KemId.MlKem768
  name = "ML-KEM-768";
  secretSize = 32;
  encSize = 1088;
  publicKeySize = 1184;
  privateKeySize = 64;
  auth = false;
  _prim = void 0;
  constructor() {
    super();
    this._prim = new MlKem768();
  }
};

// node_modules/@noble/hashes/_u64.js
var U32_MASK643 = /* @__PURE__ */ (() => BigInt(2 ** 32 - 1))();
var _32n3 = /* @__PURE__ */ BigInt(32);
function fromBig3(n, le = false) {
  if (le)
    return { h: Number(n & U32_MASK643), l: Number(n >> _32n3 & U32_MASK643) };
  return { h: Number(n >> _32n3 & U32_MASK643) | 0, l: Number(n & U32_MASK643) | 0 };
}
function split3(lst, le = false) {
  const len = lst.length;
  let Ah = new Uint32Array(len);
  let Al = new Uint32Array(len);
  for (let i = 0; i < len; i++) {
    const { h, l } = fromBig3(lst[i], le);
    [Ah[i], Al[i]] = [h, l];
  }
  return [Ah, Al];
}

// node_modules/@noble/hashes/utils.js
function isBytes3(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
var atitle = (title) => title ? `"${title}" ` : "";
function anumber3(n, title = "") {
  if (typeof n !== "number")
    throw new TypeError(atitle(title) + "expected number, got " + typeof n);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
  return n;
}
function abool(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function abytes3(value, length, title = "") {
  if (isBytes3(value) && (length === void 0 || value.length === length))
    return value;
  if (length !== void 0)
    anumber3(length, "length");
  const bytes = isBytes3(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
  const message = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes)
    throw new TypeError(message);
  throw new RangeError(message);
}
function ahash2(h) {
  if (typeof h !== "function" || typeof h.create !== "function")
    throw new TypeError("expected hash wrapped by utils.createHasher");
  anumber3(h.outputLen);
  anumber3(h.blockLen);
  if (h.outputLen < 1 || h.blockLen < 1)
    throw new Error("hash blockLen / outputLen must be >= 1");
}
var aobject = (value, label) => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError((label === "object" ? "" : `"${label}" `) + "expected object, got type=" + typeof value);
};
var aopts = (value, label) => {
  aobject(value, label);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null)
    throw new TypeError(`"${label}" expected plain object`);
  if (Object.hasOwn(value, "__proto__"))
    throw new TypeError(`"${label}.__proto__" is not allowed`);
};
function aexists3(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("hash was destroyed");
  if (checkFinished && instance.finished)
    throw new Error("digest() was already called");
}
function aoutput3(out, instance) {
  abytes3(out, void 0, "output");
  const min = instance.outputLen;
  if (!(out.length >= min)) {
    throw new RangeError('"output" expected length >= ' + min);
  }
}
function u323(arr) {
  return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean3(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
var isLE3 = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
function byteSwap2(word) {
  return word << 24 & 4278190080 | word << 8 & 16711680 | word >>> 8 & 65280 | word >>> 24 & 255;
}
function byteSwap322(arr) {
  for (let i = 0; i < arr.length; i++) {
    arr[i] = byteSwap2(arr[i]);
  }
  return arr;
}
var swap32IfBE3 = isLE3 ? (u) => u : byteSwap322;
var hasHexBuiltin = /* @__PURE__ */ (() => (
  // @ts-ignore
  typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
))();
var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
function bytesToHex(bytes) {
  abytes3(bytes);
  if (hasHexBuiltin)
    return bytes.toHex();
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += hexes[bytes[i]];
  }
  return hex;
}
function concatBytes(...arrays) {
  let sum = 0;
  for (let i = 0; i < arrays.length; i++) {
    const a = arrays[i];
    abytes3(a);
    sum += a.length;
  }
  const res = new Uint8Array(sum);
  for (let i = 0, pad = 0; i < arrays.length; i++) {
    const a = arrays[i];
    res.set(a, pad);
    pad += a.length;
  }
  return res;
}
function checkOpts(defaults, opts, title = "opts") {
  aopts(defaults, "defaults");
  if (opts !== void 0)
    aopts(opts, title);
  const merged = Object.assign(/* @__PURE__ */ Object.create(null), defaults, opts);
  return merged;
}
function createHasher3(hashCons, info = {}) {
  if (typeof hashCons !== "function")
    throw new TypeError('"hashCons" expected function, got type=' + typeof hashCons);
  info = checkOpts({}, info, "info");
  const hashC = (msg, opts) => hashCons(opts).update(msg).digest();
  const tmp = hashCons(void 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.canXOF = tmp.canXOF;
  hashC.create = (opts) => hashCons(opts);
  Object.assign(hashC, info);
  return Object.freeze(hashC);
}
function randomBytes2(bytesLength = 32) {
  anumber3(bytesLength, "bytesLength");
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  if (bytesLength > 65536)
    throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
var oidNist3 = (suffix) => ({
  // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
  // Larger suffix values would need base-128 OID encoding and a different length byte.
  oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
});

// node_modules/@noble/hashes/sha3.js
var _0n3 = BigInt(0);
var _1n3 = BigInt(1);
var _2n3 = BigInt(2);
var _7n3 = BigInt(7);
var _256n3 = BigInt(256);
var _0x71n3 = BigInt(113);
var SHA3_PI2 = [];
var SHA3_ROTL2 = [];
var _SHA3_IOTA3 = [];
for (let round = 0, R = _1n3, x = 1, y = 0; round < 24; round++) {
  [x, y] = [y, (2 * x + 3 * y) % 5];
  SHA3_PI2.push(2 * (5 * y + x));
  SHA3_ROTL2.push((round + 1) * (round + 2) / 2 % 64);
  let t = _0n3;
  for (let j = 0; j < 7; j++) {
    R = (R << _1n3 ^ (R >> _7n3) * _0x71n3) % _256n3;
    if (R & _2n3)
      t ^= _1n3 << (_1n3 << BigInt(j)) - _1n3;
  }
  _SHA3_IOTA3.push(t);
}
var IOTAS3 = split3(_SHA3_IOTA3, true);
var SHA3_IOTA_H3 = IOTAS3[0];
var SHA3_IOTA_L3 = IOTAS3[1];
var rotlSH3 = (h, l, s) => h << s | l >>> 32 - s;
var rotlSL3 = (h, l, s) => l << s | h >>> 32 - s;
var rotlBH3 = (h, l, s) => l << s - 32 | h >>> 64 - s;
var rotlBL3 = (h, l, s) => h << s - 32 | l >>> 64 - s;
var rotlH2 = (h, l, s) => s > 32 ? rotlBH3(h, l, s) : rotlSH3(h, l, s);
var rotlL2 = (h, l, s) => s > 32 ? rotlBL3(h, l, s) : rotlSL3(h, l, s);
var B = new Uint32Array(5 * 2);
function keccakP2(s, rounds = 24) {
  if (!(s instanceof Uint32Array))
    throw new TypeError('"s" expected Uint32Array(50), got type=' + typeof s);
  if (s.length !== 50)
    throw new RangeError('"s" expected Uint32Array(50), got length=' + s.length);
  anumber3(rounds, "rounds");
  if (rounds < 1 || rounds > 24)
    throw new Error('"rounds" expected integer 1..24');
  for (let round = 24 - rounds; round < 24; round++) {
    for (let x = 0; x < 10; x++)
      B[x] = s[x] ^ s[x + 10] ^ s[x + 20] ^ s[x + 30] ^ s[x + 40];
    for (let x = 0; x < 10; x += 2) {
      const idx1 = (x + 8) % 10;
      const idx0 = (x + 2) % 10;
      const B0 = B[idx0];
      const B1 = B[idx0 + 1];
      const Th = rotlH2(B0, B1, 1) ^ B[idx1];
      const Tl = rotlL2(B0, B1, 1) ^ B[idx1 + 1];
      for (let y = 0; y < 50; y += 10) {
        s[x + y] ^= Th;
        s[x + y + 1] ^= Tl;
      }
    }
    let curH = s[2];
    let curL = s[3];
    for (let t = 0; t < 24; t++) {
      const shift = SHA3_ROTL2[t];
      const Th = rotlH2(curH, curL, shift);
      const Tl = rotlL2(curH, curL, shift);
      const PI = SHA3_PI2[t];
      curH = s[PI];
      curL = s[PI + 1];
      s[PI] = Th;
      s[PI + 1] = Tl;
    }
    for (let y = 0; y < 50; y += 10) {
      const b0 = s[y], b1 = s[y + 1], b2 = s[y + 2], b3 = s[y + 3];
      s[y] ^= ~s[y + 2] & s[y + 4];
      s[y + 1] ^= ~s[y + 3] & s[y + 5];
      s[y + 2] ^= ~s[y + 4] & s[y + 6];
      s[y + 3] ^= ~s[y + 5] & s[y + 7];
      s[y + 4] ^= ~s[y + 6] & s[y + 8];
      s[y + 5] ^= ~s[y + 7] & s[y + 9];
      s[y + 6] ^= ~s[y + 8] & b0;
      s[y + 7] ^= ~s[y + 9] & b1;
      s[y + 8] ^= ~b0 & b2;
      s[y + 9] ^= ~b1 & b3;
    }
    s[0] ^= SHA3_IOTA_H3[round];
    s[1] ^= SHA3_IOTA_L3[round];
  }
  clean3(B);
}
var Keccak2 = class _Keccak {
  state;
  pos = 0;
  posOut = 0;
  finished = false;
  state32;
  destroyed = false;
  blockLen;
  suffix;
  outputLen;
  canXOF;
  enableXOF = false;
  rounds;
  // NOTE: we accept arguments in bytes instead of bits here.
  constructor(blockLen, suffix, outputLen, enableXOF = false, rounds = 24) {
    anumber3(blockLen, "blockLen");
    anumber3(suffix, "suffix");
    anumber3(rounds, "rounds");
    abool(enableXOF, "enableXOF");
    this.blockLen = blockLen;
    this.suffix = suffix;
    this.outputLen = outputLen;
    this.enableXOF = enableXOF;
    this.canXOF = enableXOF;
    this.rounds = rounds;
    anumber3(outputLen, "outputLen");
    if (!(0 < blockLen && blockLen < 200))
      throw new Error('"blockLen" must be 1..199');
    this.state = new Uint8Array(200);
    this.state32 = u323(this.state);
  }
  clone() {
    return this._cloneInto();
  }
  keccak() {
    swap32IfBE3(this.state32);
    keccakP2(this.state32, this.rounds);
    swap32IfBE3(this.state32);
    this.posOut = 0;
    this.pos = 0;
  }
  update(data) {
    aexists3(this);
    abytes3(data);
    const { blockLen, state, state32 } = this;
    const len = data.length;
    const canUseU32 = blockLen % 4 === 0 && data.byteOffset % 4 === 0;
    const blockLen32 = blockLen / 4;
    const data32 = canUseU32 && len >= blockLen ? u323(data) : void 0;
    for (let pos = 0; pos < len; ) {
      if (data32 !== void 0 && this.pos === 0 && pos % 4 === 0 && len - pos >= blockLen) {
        for (let i = 0, o = pos / 4; i < blockLen32; i++)
          state32[i] ^= data32[o + i];
        pos += blockLen;
        this.pos = blockLen;
        this.keccak();
        continue;
      }
      const take = Math.min(blockLen - this.pos, len - pos);
      for (let i = 0; i < take; i++)
        state[this.pos++] ^= data[pos++];
      if (this.pos === blockLen)
        this.keccak();
    }
    return this;
  }
  finish() {
    if (this.finished)
      return;
    this.finished = true;
    const { state, suffix, pos, blockLen } = this;
    state[pos] ^= suffix;
    if ((suffix & 128) !== 0 && pos === blockLen - 1)
      this.keccak();
    state[blockLen - 1] ^= 128;
    this.keccak();
  }
  writeInto(out) {
    aexists3(this, false);
    abytes3(out);
    this.finish();
    const bufferOut = this.state;
    const { blockLen } = this;
    for (let pos = 0, len = out.length; pos < len; ) {
      if (this.posOut >= blockLen)
        this.keccak();
      const take = Math.min(blockLen - this.posOut, len - pos);
      out.set(bufferOut.subarray(this.posOut, this.posOut + take), pos);
      this.posOut += take;
      pos += take;
    }
    return out;
  }
  xofInto(out) {
    if (!this.enableXOF)
      throw new Error("XOF is not enabled");
    return this.writeInto(out);
  }
  xof(bytes) {
    anumber3(bytes);
    return this.xofInto(new Uint8Array(bytes));
  }
  digestInto(out) {
    aoutput3(out, this);
    if (this.finished)
      throw new Error("digest() was already called");
    this.writeInto(out.length === this.outputLen ? out : out.subarray(0, this.outputLen));
    this.destroy();
  }
  digest() {
    const out = new Uint8Array(this.outputLen);
    this.digestInto(out);
    return out;
  }
  destroy() {
    this.destroyed = true;
    clean3(this.state);
  }
  _cloneInto(to) {
    const { blockLen, suffix, outputLen, rounds, enableXOF } = this;
    to ||= new _Keccak(blockLen, suffix, outputLen, enableXOF, rounds);
    to.blockLen = blockLen;
    to.state32.set(this.state32);
    to.pos = this.pos;
    to.posOut = this.posOut;
    to.finished = this.finished;
    to.rounds = rounds;
    to.suffix = suffix;
    to.outputLen = outputLen;
    to.enableXOF = enableXOF;
    to.canXOF = this.canXOF;
    to.destroyed = this.destroyed;
    return to;
  }
};
var genShake = (suffix, blockLen, outputLen, info = {}) => createHasher3((opts = {}) => {
  opts = checkOpts({}, opts);
  return new Keccak2(blockLen, suffix, opts.dkLen === void 0 ? outputLen : opts.dkLen, true);
}, info);
var shake1283 = /* @__PURE__ */ genShake(31, 168, 16, /* @__PURE__ */ oidNist3(11));
var shake2563 = /* @__PURE__ */ genShake(31, 136, 32, /* @__PURE__ */ oidNist3(12));

// ts-mls/src/crypto/implementation/default/mlKem768.ts
var ascii = new TextEncoder();
var hpkeVersion = ascii.encode("HPKE-v1");
var deriveKeyPairLabel = ascii.encode("DeriveKeyPair");
var MlKem7683 = class extends MlKem7682 {
  async deriveKeyPair(ikm) {
    const suiteId = Uint8Array.of(75, 69, 77, this.id >>> 8, this.id & 255);
    const kdf = shake2563.create({ dkLen: this.privateKeySize });
    const input = toArrayBuffer(ikm);
    let seed;
    try {
      seed = kdf.update(new Uint8Array(input)).update(hpkeVersion).update(suiteId).update(Uint8Array.of(0, deriveKeyPairLabel.length)).update(deriveKeyPairLabel).update(Uint8Array.of(0, this.privateKeySize)).digest();
      return await super.deriveKeyPair(seed);
    } finally {
      seed?.fill(0);
      clearBuffer(input, ikm);
    }
  }
};

// ts-mls/src/crypto/implementation/default/makeDhKem.ts
async function makeDhKem(kemAlg) {
  switch (kemAlg) {
    case "DHKEM-P256-HKDF-SHA256":
      return new DhkemP256HkdfSha256();
    case "DHKEM-X25519-HKDF-SHA256":
      return new DhkemX25519HkdfSha256();
    case "DHKEM-X448-HKDF-SHA512": {
      try {
        const { DhkemX448HkdfSha512: DhkemX448HkdfSha5122 } = await Promise.resolve().then(() => __toESM(require_dhkem_x448(), 1));
        return new DhkemX448HkdfSha5122();
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@hpke/dhkem-x448' is not installed. Please install it to use this feature."
        );
      }
    }
    case "DHKEM-P521-HKDF-SHA512":
      return new DhkemP521HkdfSha512();
    case "DHKEM-P384-HKDF-SHA384":
      return new DhkemP384HkdfSha384();
    case "ML-KEM-512":
      try {
        const { MlKem512: MlKem5123 } = await Promise.resolve().then(() => __toESM(require_ml_kem(), 1));
        return new MlKem5123();
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@hpke/ml-kem' is not installed. Please install it to use this feature."
        );
      }
    case "ML-KEM-768":
      return new MlKem7683();
    case "ML-KEM-1024":
      try {
        const { MlKem1024: MlKem10243 } = await Promise.resolve().then(() => __toESM(require_ml_kem(), 1));
        return new MlKem10243();
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@hpke/ml-kem' is not installed. Please install it to use this feature."
        );
      }
    case "X-Wing":
      try {
        const { XWing } = await Promise.resolve().then(() => __toESM(require_hybridkem_x_wing(), 1));
        return new XWing();
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@hpke/hybridkem-x-wing' is not installed. Please install it to use this feature."
        );
      }
  }
}

// ts-mls/src/crypto/implementation/default/makeHpke.ts
async function makeHpke(hpkealg) {
  const [aead, aeadInterface] = await makeAead(hpkealg.aead);
  const cs = new CipherSuite({
    kem: await makeDhKem(hpkealg.kem),
    kdf: makeKdf(hpkealg.kdf),
    aead: aeadInterface
  });
  return makeGenericHpke(hpkealg, aead, cs);
}

// ts-mls/src/crypto/implementation/default/rng.ts
var defaultRng = {
  randomBytes(n) {
    return crypto.getRandomValues(new Uint8Array(n));
  }
};

// node_modules/@noble/curves/utils.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
function aobject2(value, title = "object") {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
  return value;
}
var atitle2 = (title) => title ? `"${title}" ` : "";
function abool2(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle2(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function validateObject(object, fields = {}, optFields = {}, title = "object") {
  aobject2(object, title);
  aobject2(fields, "fields");
  aobject2(optFields, "optFields");
  function checkField(fieldName, expectedType, isOpt) {
    const label = title === "object" ? `param "${String(fieldName)}"` : `"${title}.${String(fieldName)}"`;
    const val = object[fieldName];
    if (!Object.hasOwn(object, fieldName) && (isOpt ? val !== void 0 : expectedType !== "function")) {
      throw new TypeError(`${label} is invalid: expected own property`);
    }
    if (isOpt && val === void 0)
      return;
    const current = typeof val;
    if (current !== expectedType || val === null)
      throw new TypeError(`${label} is invalid: expected ${expectedType}, got ${current}`);
  }
  const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
  iter(fields, false);
  iter(optFields, true);
}

// node_modules/@noble/curves/abstract/fft.js
function checkU32(n, title = "n") {
  if (typeof n !== "number")
    throw new TypeError(`wrong u32 integer "${title}": expected number, got type=${typeof n}`);
  if (!Number.isSafeInteger(n) || n < 0 || n > 4294967295)
    throw new RangeError(`wrong u32 integer "${title}": expected 0..4294967295, got ${n}`);
  return n;
}
function isPowerOfTwo(x) {
  checkU32(x, "x");
  return (x & x - 1) === 0 && x !== 0;
}
function reverseBits(n, bits) {
  checkU32(n);
  if (typeof bits !== "number")
    throw new TypeError('"bits" expected number, got type=' + typeof bits);
  if (!Number.isSafeInteger(bits) || bits < 0 || bits > 32)
    throw new Error(`expected integer 0 <= bits <= 32, got ${bits}`);
  let reversed = 0;
  for (let i = 0; i < bits; i++, n >>>= 1)
    reversed = reversed << 1 | n & 1;
  return reversed >>> 0;
}
function log22(n) {
  checkU32(n);
  return 31 - Math.clz32(n);
}
function bitReversalInplace(values) {
  if (!values || typeof values !== "object" || typeof values.length !== "number")
    throw new TypeError('"values" expected array-like, got type=' + typeof values);
  const n = values.length;
  if (!isPowerOfTwo(n))
    throw new Error("expected positive power-of-two length, got " + n);
  const bits = log22(n);
  for (let i = 0; i < n; i++) {
    const j = reverseBits(i, bits);
    if (i < j) {
      const tmp = values[i];
      values[i] = values[j];
      values[j] = tmp;
    }
  }
  return values;
}
var FFTCore = (F2, coreOpts) => {
  validateObject(coreOpts, { N: "number", roots: "object", dit: "boolean" }, { invertButterflies: "boolean", skipStages: "number", brp: "boolean" }, "coreOpts");
  const { N: N3, roots, dit, invertButterflies = false, skipStages = 0, brp = true } = coreOpts;
  checkU32(N3, "coreOpts.N");
  const bits = log22(N3);
  if (!isPowerOfTwo(N3))
    throw new Error("FFT: Polynomial size should be power of two");
  checkU32(skipStages, "coreOpts.skipStages");
  const maxSkipStages = bits === 0 ? 0 : bits - 1;
  if (skipStages > maxSkipStages)
    throw new Error(`FFT: wrong skipStages: expected 0 <= skipStages <= ${maxSkipStages}`);
  if (roots.length !== N3)
    throw new Error(`FFT: wrong roots length: expected ${N3}, got ${roots.length}`);
  const isDit = dit !== invertButterflies;
  return (values) => {
    if (values.length !== N3)
      throw new Error("FFT: wrong Polynomial length");
    if (dit && brp)
      bitReversalInplace(values);
    for (let i = 0, g = 1; i < bits - skipStages; i++) {
      const s = dit ? i + 1 + skipStages : bits - i;
      const m = 1 << s;
      const m2 = m >> 1;
      const stride = N3 >> s;
      for (let k = 0; k < N3; k += m) {
        for (let j = 0, grp = g++; j < m2; j++) {
          const rootPos = invertButterflies ? dit ? N3 - grp : grp : j * stride;
          const i0 = k + j;
          const i1 = k + j + m2;
          const omega = roots[rootPos];
          const b = values[i1];
          const a = values[i0];
          if (isDit) {
            const t = F2.mul(b, omega);
            values[i0] = F2.add(a, t);
            values[i1] = F2.sub(a, t);
          } else if (invertButterflies) {
            values[i0] = F2.add(b, a);
            values[i1] = F2.mul(F2.sub(b, a), omega);
          } else {
            values[i0] = F2.add(a, b);
            values[i1] = F2.mul(F2.sub(a, b), omega);
          }
        }
      }
    }
    if (!dit && brp)
      bitReversalInplace(values);
    return values;
  };
};

// node_modules/@noble/post-quantum/utils.js
/*! noble-post-quantum - MIT License (c) 2024 Paul Miller (paulmillr.com) */
var abytesDoc = abytes3;
var randomBytes3 = randomBytes2;
function aarray2(item, title, inner = () => {
}) {
  if (!Array.isArray(item))
    throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
  for (let i = 0; i < item.length; i++)
    inner(item[i], `${title}[${i}]`);
  return item;
}
function aobject3(value, title = "object") {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
  return value;
}
function equalBytes(a, b) {
  a = abytes3(a);
  b = abytes3(b);
  if (a.length !== b.length)
    return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++)
    diff |= a[i] ^ b[i];
  return diff === 0;
}
function validateOpts(opts) {
  if (isBytes3(opts))
    throw new TypeError('"opts" expected object, got Uint8Array');
  aobject3(opts, "opts");
  const proto = Object.getPrototypeOf(opts);
  if (proto !== null && proto !== Object.prototype)
    throw new TypeError('"opts" expected a plain object');
}
var VER_OPT_KEYS = /* @__PURE__ */ Object.freeze([
  "context"
]);
var SIG_OPT_KEYS = /* @__PURE__ */ Object.freeze([
  "context",
  "extraEntropy"
]);
function checkOptKeys(opts, allowed) {
  validateOpts(opts);
  const normalized = Object.assign(/* @__PURE__ */ Object.create(null), opts);
  for (const [k, v] of Object.entries(normalized)) {
    if (v === void 0)
      continue;
    if (!allowed.includes(k))
      throw new TypeError('unexpected option "' + String(k) + '"; expected one of: ' + allowed.join(", "));
  }
  return Object.freeze(normalized);
}
function validateVerOpts(opts, allowed = VER_OPT_KEYS) {
  const normalized = checkOptKeys(opts, allowed);
  if (normalized.context !== void 0)
    abytes3(normalized.context, void 0, "opts.context");
  return normalized;
}
function validateSigOpts(opts, allowed = SIG_OPT_KEYS) {
  const normalized = checkOptKeys(opts, allowed);
  if (normalized.context !== void 0)
    abytes3(normalized.context, void 0, "opts.context");
  if (normalized.extraEntropy !== false && normalized.extraEntropy !== void 0)
    abytes3(normalized.extraEntropy, void 0, "opts.extraEntropy");
  return normalized;
}
function splitCoder(label, ...lengths) {
  const getLength = (c) => typeof c === "number" ? c : c.bytesLen;
  const bytesLen = lengths.reduce((sum, a) => sum + getLength(a), 0);
  return {
    bytesLen,
    encode: (bufs) => {
      const res = new Uint8Array(bytesLen);
      for (let i = 0, pos = 0; i < lengths.length; i++) {
        const c = lengths[i];
        const l = getLength(c);
        const b = typeof c === "number" ? bufs[i] : c.encode(bufs[i]);
        abytes3(b, l, label);
        res.set(b, pos);
        if (typeof c !== "number")
          b.fill(0);
        pos += l;
      }
      return res;
    },
    decode: (buf) => {
      abytes3(buf, bytesLen, label);
      const res = [];
      for (const c of lengths) {
        const l = getLength(c);
        const b = buf.subarray(0, l);
        res.push(typeof c === "number" ? b : c.decode(b));
        buf = buf.subarray(l);
      }
      return res;
    }
  };
}
function vecCoder(c, vecLen) {
  const coder = c;
  const bytesLen = vecLen * coder.bytesLen;
  return {
    bytesLen,
    encode: (u) => {
      const uArr = aarray2(u, "u");
      if (uArr.length !== vecLen)
        throw new RangeError(`vecCoder.encode: wrong length=${uArr.length}. Expected: ${vecLen}`);
      const res = new Uint8Array(bytesLen);
      for (let i = 0, pos = 0; i < uArr.length; i++) {
        const b = coder.encode(uArr[i]);
        res.set(b, pos);
        b.fill(0);
        pos += b.length;
      }
      return res;
    },
    decode: (a) => {
      abytes3(a, bytesLen);
      const r = [];
      for (let i = 0; i < a.length; i += coder.bytesLen)
        r.push(coder.decode(a.subarray(i, i + coder.bytesLen)));
      return r;
    }
  };
}
function cleanBytes(...list) {
  for (const t of list) {
    if (Array.isArray(t))
      for (const b of t)
        b.fill(0);
    else
      t.fill(0);
  }
}
function getMask(bits) {
  anumber3(bits, "bits");
  if (bits > 32)
    throw new RangeError('"bits" expected <= 32, got ' + bits);
  return bits === 32 ? 4294967295 : ~(-1 << bits) >>> 0;
}
var EMPTY2 = /* @__PURE__ */ Uint8Array.of();
function getMessage(msg, ctx = EMPTY2) {
  abytes3(msg, void 0, "msg");
  abytes3(ctx, void 0, "ctx");
  if (ctx.length > 255)
    throw new RangeError("context should be 255 bytes or less");
  return concatBytes(new Uint8Array([0, ctx.length]), ctx, msg);
}
var oidNistP = /* @__PURE__ */ Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2]);
var XOF_OID_OUTPUT_LEN = /* @__PURE__ */ (() => ({
  "060960864801650304020b": 32,
  // id-shake128, SHAKE128(M, 256)
  "060960864801650304020c": 64
  // id-shake256, SHAKE256(M, 512)
}))();
function checkHash(hash, requiredStrength = 0) {
  if (typeof hash !== "function" || typeof hash.create !== "function")
    throw new TypeError('"hash" expected hash function, got type=' + typeof hash);
  ahash2(hash);
  anumber3(requiredStrength, "requiredStrength");
  const oid = hash.oid;
  abytes3(oid, void 0, "hash.oid");
  if (!equalBytes(oid.subarray(0, 10), oidNistP))
    throw new Error('"hash.oid" is invalid: expected NIST hash');
  const xofLen = XOF_OID_OUTPUT_LEN[bytesToHex(oid)];
  if (xofLen !== void 0 && hash.outputLen !== xofLen) {
    throw new Error("Pre-hash XOF output length must be " + xofLen + " bytes for this OID, got: " + hash.outputLen);
  }
  const collisionResistance = hash.outputLen * 8 / 2;
  if (requiredStrength > collisionResistance) {
    throw new Error("Pre-hash security strength too low: " + collisionResistance + ", required: " + requiredStrength);
  }
}
function getMessagePrehash(hash, msg, ctx = EMPTY2) {
  checkHash(hash);
  abytes3(msg, void 0, "msg");
  abytes3(ctx, void 0, "ctx");
  if (ctx.length > 255)
    throw new RangeError("context should be 255 bytes or less");
  const hashed = hash(msg);
  return concatBytes(new Uint8Array([1, ctx.length]), ctx, hash.oid, hashed);
}

// node_modules/@noble/post-quantum/_crystals.js
/*! noble-post-quantum - MIT License (c) 2024 Paul Miller (paulmillr.com) */
var genCrystals = (opts) => {
  const { newPoly: newPoly2, N: N3, Q: Q3, F: F2, ROOT_OF_UNITY: ROOT_OF_UNITY2, brvBits, isKyber } = opts;
  const mod2 = (a, modulo = Q3) => {
    const result = a % modulo | 0;
    return (result >= 0 ? result | 0 : modulo + result | 0) | 0;
  };
  const smod = (a, modulo = Q3) => {
    const r = mod2(a, modulo) | 0;
    return (r > modulo >> 1 ? r - modulo | 0 : r) | 0;
  };
  function getZettas() {
    const out = newPoly2(N3);
    for (let i = 0; i < N3; i++) {
      const b = reverseBits(i, brvBits);
      const p = BigInt(ROOT_OF_UNITY2) ** BigInt(b) % BigInt(Q3);
      out[i] = Number(p) | 0;
    }
    return out;
  }
  const nttZetas = getZettas();
  const inv = (_a) => {
    throw new Error("not implemented");
  };
  const field = isKyber ? {
    add: (a, b) => {
      const r = a + b | 0;
      return r >= Q3 ? r - Q3 | 0 : r;
    },
    sub: (a, b) => {
      const r = a - b | 0;
      return r < 0 ? r + Q3 | 0 : r;
    },
    mul: (a, b) => mod2((a | 0) * (b | 0)) | 0,
    inv
  } : {
    add: (a, b) => mod2((a | 0) + (b | 0)) | 0,
    sub: (a, b) => mod2((a | 0) - (b | 0)) | 0,
    mul: (a, b) => mod2((a | 0) * (b | 0)) | 0,
    inv
  };
  const nttOpts = {
    N: N3,
    roots: nttZetas,
    invertButterflies: true,
    skipStages: isKyber ? 1 : 0,
    brp: false
  };
  const dif = FFTCore(field, { dit: false, ...nttOpts });
  const dit = FFTCore(field, { dit: true, ...nttOpts });
  const NTT = {
    encode: (r) => {
      return dif(r);
    },
    decode: (r) => {
      dit(r);
      for (let i = 0; i < r.length; i++)
        r[i] = mod2(F2 * r[i]);
      return r;
    }
  };
  const bitsCoder = (d, c) => {
    for (let i = 0, bufLen = 0; i < N3; i++) {
      bufLen += d;
      if (bufLen > 32)
        getMask(bufLen);
      bufLen %= 8;
    }
    const mask = getMask(d);
    const bytesLen = d * (N3 / 8);
    return {
      bytesLen,
      encode: (poly_) => {
        const poly = poly_;
        const r = new Uint8Array(bytesLen);
        for (let i = 0, buf = 0, bufLen = 0, pos = 0; i < poly.length; i++) {
          buf |= (c.encode(poly[i]) & mask) << bufLen;
          bufLen += d;
          for (; bufLen >= 8; bufLen -= 8, buf >>= 8)
            r[pos++] = buf & 255;
        }
        return r;
      },
      decode: (bytes) => {
        const r = newPoly2(N3);
        for (let i = 0, buf = 0, bufLen = 0, pos = 0; i < bytes.length; i++) {
          buf |= bytes[i] << bufLen;
          bufLen += 8;
          for (; bufLen >= d; bufLen -= d, buf >>= d)
            r[pos++] = c.decode(buf & mask);
        }
        return r;
      }
    };
  };
  return {
    mod: mod2,
    smod,
    nttZetas,
    NTT: {
      encode: (r) => NTT.encode(r),
      decode: (r) => NTT.decode(r)
    },
    bitsCoder
  };
};
var createXofShake = (shake) => (seed, blockLen) => {
  if (!blockLen)
    blockLen = shake.blockLen;
  const _seed = new Uint8Array(seed.length + 2);
  _seed.set(seed);
  const seedLen = seed.length;
  const buf = new Uint8Array(blockLen);
  let h = shake.create({});
  let calls = 0;
  let xofs = 0;
  return {
    stats: () => ({ calls, xofs }),
    get: (x, y) => {
      _seed[seedLen + 0] = x;
      _seed[seedLen + 1] = y;
      h.destroy();
      h = shake.create({}).update(_seed);
      calls++;
      return () => {
        xofs++;
        return h.xofInto(buf);
      };
    },
    clean: () => {
      h.destroy();
      cleanBytes(buf, _seed);
    }
  };
};
var XOF128 = /* @__PURE__ */ createXofShake(shake1283);
var XOF256 = /* @__PURE__ */ createXofShake(shake2563);

// node_modules/@noble/post-quantum/ml-dsa.js
/*! noble-post-quantum - MIT License (c) 2024 Paul Miller (paulmillr.com) */
var INTERNAL_SIG_OPT_KEYS = /* @__PURE__ */ Object.freeze([
  "extraEntropy",
  "externalMu"
]);
var INTERNAL_VER_OPT_KEYS = /* @__PURE__ */ Object.freeze(["externalMu"]);
function validateInternalOpts(opts, allowed) {
  const normalized = checkOptKeys(opts, allowed);
  if (normalized.externalMu !== void 0)
    abool2(normalized.externalMu, "opts.externalMu");
  return normalized;
}
var N2 = 256;
var Q2 = 8380417;
var ROOT_OF_UNITY = 1753;
var F = 8347681;
var D = 13;
var GAMMA2_1 = Math.floor((Q2 - 1) / 88) | 0;
var GAMMA2_2 = Math.floor((Q2 - 1) / 32) | 0;
var PARAMS = /* @__PURE__ */ (() => Object.freeze({
  2: Object.freeze({
    K: 4,
    L: 4,
    D,
    GAMMA1: 2 ** 17,
    GAMMA2: GAMMA2_1,
    TAU: 39,
    ETA: 2,
    OMEGA: 80
  }),
  3: Object.freeze({
    K: 6,
    L: 5,
    D,
    GAMMA1: 2 ** 19,
    GAMMA2: GAMMA2_2,
    TAU: 49,
    ETA: 4,
    OMEGA: 55
  }),
  5: Object.freeze({
    K: 8,
    L: 7,
    D,
    GAMMA1: 2 ** 19,
    GAMMA2: GAMMA2_2,
    TAU: 60,
    ETA: 2,
    OMEGA: 75
  })
}))();
var newPoly = (n) => new Int32Array(n);
var crystals = /* @__PURE__ */ genCrystals({
  N: N2,
  Q: Q2,
  F,
  ROOT_OF_UNITY,
  newPoly,
  isKyber: false,
  brvBits: 8
});
var id = (n) => n;
var polyCoder = (d, compress = id, verify = id) => crystals.bitsCoder(d, {
  encode: (i) => compress(verify(i)),
  decode: (i) => verify(compress(i))
});
var polyAdd = (a_, b_) => {
  const a = a_;
  const b = b_;
  for (let i = 0; i < a.length; i++)
    a[i] = crystals.mod(a[i] + b[i]);
  return a;
};
var polySub = (a_, b_) => {
  const a = a_;
  const b = b_;
  for (let i = 0; i < a.length; i++)
    a[i] = crystals.mod(a[i] - b[i]);
  return a;
};
var polyShiftl = (p_) => {
  const p = p_;
  for (let i = 0; i < N2; i++)
    p[i] <<= D;
  return p;
};
var polyChknorm = (p_, B2) => {
  const p = p_;
  for (let i = 0; i < N2; i++)
    if (Math.abs(crystals.smod(p[i])) >= B2)
      return true;
  return false;
};
var MultiplyNTTs = (a_, b_) => {
  const a = a_;
  const b = b_;
  const c = newPoly(N2);
  for (let i = 0; i < a.length; i++)
    c[i] = crystals.mod(a[i] * b[i]);
  return c;
};
function RejNTTPoly(xof_) {
  const xof = xof_;
  const r = newPoly(N2);
  for (let j = 0; j < N2; ) {
    const b = xof();
    if (b.length % 3)
      throw new Error("RejNTTPoly: unaligned block");
    for (let i = 0; j < N2 && i <= b.length - 3; i += 3) {
      const t = (b[i + 0] | b[i + 1] << 8 | b[i + 2] << 16) & 8388607;
      if (t < Q2)
        r[j++] = t;
    }
  }
  return r;
}
function getDilithium(opts_) {
  const opts = opts_;
  const { K, L, GAMMA1, GAMMA2, TAU, ETA, OMEGA } = opts;
  const { CRH_BYTES, TR_BYTES, C_TILDE_BYTES, XOF128: XOF1282, XOF256: XOF2562, securityLevel } = opts;
  if (![2, 4].includes(ETA))
    throw new Error("Wrong ETA");
  if (![1 << 17, 1 << 19].includes(GAMMA1))
    throw new Error("Wrong GAMMA1");
  if (![GAMMA2_1, GAMMA2_2].includes(GAMMA2))
    throw new Error("Wrong GAMMA2");
  const BETA = TAU * ETA;
  const decompose = (r) => {
    const rPlus = crystals.mod(r);
    const r0 = crystals.smod(rPlus, 2 * GAMMA2) | 0;
    if (rPlus - r0 === Q2 - 1)
      return { r1: 0 | 0, r0: r0 - 1 | 0 };
    const r1 = Math.floor((rPlus - r0) / (2 * GAMMA2)) | 0;
    return { r1, r0 };
  };
  const HighBits = (r) => decompose(r).r1;
  const LowBits = (r) => decompose(r).r0;
  const MakeHint = (z, r) => {
    const res0 = z <= GAMMA2 || z > Q2 - GAMMA2 || z === Q2 - GAMMA2 && r === 0 ? 0 : 1;
    return res0;
  };
  const HINT_M = Math.floor((Q2 - 1) / (2 * GAMMA2));
  const UseHint = (h, r) => {
    const { r1, r0 } = decompose(r);
    if (h === 1)
      return r0 > 0 ? crystals.mod(r1 + 1, HINT_M) | 0 : crystals.mod(r1 - 1, HINT_M) | 0;
    return r1 | 0;
  };
  const Power2Round = (r) => {
    const rPlus = crystals.mod(r);
    const r0 = crystals.smod(rPlus, 2 ** D) | 0;
    return { r1: Math.floor((rPlus - r0) / 2 ** D) | 0, r0 };
  };
  const hintCoder = {
    bytesLen: OMEGA + K,
    encode: (h_) => {
      const h = h_;
      if (h === false)
        throw new Error("hint.encode: hint is false");
      const res = new Uint8Array(OMEGA + K);
      for (let i = 0, k = 0; i < K; i++) {
        for (let j = 0; j < N2; j++)
          if (h[i][j] !== 0)
            res[k++] = j;
        res[OMEGA + i] = k;
      }
      return res;
    },
    decode: (buf) => {
      const h = [];
      let k = 0;
      for (let i = 0; i < K; i++) {
        const hi = newPoly(N2);
        if (buf[OMEGA + i] < k || buf[OMEGA + i] > OMEGA)
          return false;
        for (let j = k; j < buf[OMEGA + i]; j++) {
          if (j > k && buf[j] <= buf[j - 1])
            return false;
          hi[buf[j]] = 1;
        }
        k = buf[OMEGA + i];
        h.push(hi);
      }
      for (let j = k; j < OMEGA; j++)
        if (buf[j] !== 0)
          return false;
      return h;
    }
  };
  const ETACoder = polyCoder(ETA === 2 ? 3 : 4, (i) => ETA - i, (i) => {
    if (!(-ETA <= i && i <= ETA))
      throw new Error(`malformed key s1/s3 ${i} outside of ETA range [${-ETA}, ${ETA}]`);
    return i;
  });
  const T0Coder = polyCoder(13, (i) => (1 << D - 1) - i);
  const T1Coder = polyCoder(10);
  const ZCoder = polyCoder(GAMMA1 === 1 << 17 ? 18 : 20, (i) => crystals.smod(GAMMA1 - i));
  const W1Coder = polyCoder(GAMMA2 === GAMMA2_1 ? 6 : 4);
  const W1Vec = vecCoder(W1Coder, K);
  const publicCoder = splitCoder("publicKey", 32, vecCoder(T1Coder, K));
  const secretCoder = splitCoder("secretKey", 32, 32, TR_BYTES, vecCoder(ETACoder, L), vecCoder(ETACoder, K), vecCoder(T0Coder, K));
  const sigCoder = splitCoder("signature", C_TILDE_BYTES, vecCoder(ZCoder, L), hintCoder);
  const CoefFromHalfByte = ETA === 2 ? (n) => n < 15 ? 2 - n % 5 : false : (n) => n < 9 ? 4 - n : false;
  function RejBoundedPoly(xof_) {
    const xof = xof_;
    const r = newPoly(N2);
    for (let j = 0; j < N2; ) {
      const b = xof();
      for (let i = 0; j < N2 && i < b.length; i += 1) {
        const d1 = CoefFromHalfByte(b[i] & 15);
        const d2 = CoefFromHalfByte(b[i] >> 4 & 15);
        if (d1 !== false)
          r[j++] = d1;
        if (j < N2 && d2 !== false)
          r[j++] = d2;
      }
    }
    return r;
  }
  const SampleInBall = (seed) => {
    const pre = newPoly(N2);
    const s = shake2563.create({}).update(seed);
    const buf = new Uint8Array(shake2563.blockLen);
    s.xofInto(buf);
    const masks = buf.slice(0, 8);
    for (let i = N2 - TAU, pos = 8, maskPos = 0, maskBit = 0; i < N2; i++) {
      let b = i + 1;
      for (; b > i; ) {
        b = buf[pos++];
        if (pos < shake2563.blockLen)
          continue;
        s.xofInto(buf);
        pos = 0;
      }
      pre[i] = pre[b];
      pre[b] = 1 - ((masks[maskPos] >> maskBit++ & 1) << 1);
      if (maskBit >= 8) {
        maskPos++;
        maskBit = 0;
      }
    }
    return pre;
  };
  const polyPowerRound = (p_) => {
    const p = p_;
    const res0 = newPoly(N2);
    const res1 = newPoly(N2);
    for (let i = 0; i < p.length; i++) {
      const { r0, r1 } = Power2Round(p[i]);
      res0[i] = r0;
      res1[i] = r1;
    }
    return { r0: res0, r1: res1 };
  };
  const polyUseHint = (u_, h_) => {
    const u = u_;
    const h = h_;
    for (let i = 0; i < N2; i++)
      u[i] = UseHint(h[i], u[i]);
    return u;
  };
  const polyMakeHint = (a_, b_) => {
    const a = a_;
    const b = b_;
    const v = newPoly(N2);
    let cnt = 0;
    for (let i = 0; i < N2; i++) {
      const h = MakeHint(a[i], b[i]);
      v[i] = h;
      cnt += h;
    }
    return { v, cnt };
  };
  const signRandBytes = 32;
  const seedCoder = splitCoder("seed", 32, 64, 32);
  const internal = Object.freeze({
    info: Object.freeze({ type: "internal-ml-dsa" }),
    lengths: Object.freeze({
      secretKey: secretCoder.bytesLen,
      publicKey: publicCoder.bytesLen,
      seed: 32,
      signature: sigCoder.bytesLen,
      signRand: signRandBytes
    }),
    keygen: (seed) => {
      const seedDst = new Uint8Array(32 + 2);
      const randSeed = seed === void 0;
      if (randSeed)
        seed = randomBytes3(32);
      abytesDoc(seed, 32, "seed");
      seedDst.set(seed);
      if (randSeed)
        cleanBytes(seed);
      seedDst[32] = K;
      seedDst[33] = L;
      const [rho, rhoPrime, K_] = seedCoder.decode(shake2563(seedDst, { dkLen: seedCoder.bytesLen }));
      const xofPrime = XOF2562(rhoPrime);
      const s1 = [];
      for (let i = 0; i < L; i++)
        s1.push(RejBoundedPoly(xofPrime.get(i & 255, i >> 8 & 255)));
      const s2 = [];
      for (let i = L; i < L + K; i++)
        s2.push(RejBoundedPoly(xofPrime.get(i & 255, i >> 8 & 255)));
      const s1Hat = s1.map((i) => crystals.NTT.encode(i.slice()));
      const t0 = [];
      const t1 = [];
      const xof = XOF1282(rho);
      const t = newPoly(N2);
      for (let i = 0; i < K; i++) {
        cleanBytes(t);
        for (let j = 0; j < L; j++) {
          const aij = RejNTTPoly(xof.get(j, i));
          polyAdd(t, MultiplyNTTs(aij, s1Hat[j]));
        }
        crystals.NTT.decode(t);
        const { r0, r1 } = polyPowerRound(polyAdd(t, s2[i]));
        t0.push(r0);
        t1.push(r1);
      }
      const publicKey = publicCoder.encode([rho, t1]);
      const tr = shake2563(publicKey, { dkLen: TR_BYTES });
      const secretKey = secretCoder.encode([rho, K_, tr, s1, s2, t0]);
      xof.clean();
      xofPrime.clean();
      cleanBytes(rho, rhoPrime, K_, s1, s2, s1Hat, t, t0, t1, tr, seedDst);
      return {
        publicKey,
        secretKey
      };
    },
    getPublicKey: (secretKey) => {
      const [rho, _K, _tr, s1, s2, _t0] = secretCoder.decode(secretKey);
      const xof = XOF1282(rho);
      const s1Hat = s1.map((p) => crystals.NTT.encode(p.slice()));
      const t1 = [];
      const tmp = newPoly(N2);
      for (let i = 0; i < K; i++) {
        tmp.fill(0);
        for (let j = 0; j < L; j++) {
          const aij = RejNTTPoly(xof.get(j, i));
          polyAdd(tmp, MultiplyNTTs(aij, s1Hat[j]));
        }
        crystals.NTT.decode(tmp);
        polyAdd(tmp, s2[i]);
        const { r1 } = polyPowerRound(tmp);
        t1.push(r1);
      }
      xof.clean();
      cleanBytes(tmp, s1Hat, _t0, s1, s2);
      return publicCoder.encode([rho, t1]);
    },
    // NOTE: random is optional.
    sign: (msg, secretKey, opts2 = {}) => {
      opts2 = validateSigOpts(opts2, INTERNAL_SIG_OPT_KEYS);
      opts2 = validateInternalOpts(opts2, INTERNAL_SIG_OPT_KEYS);
      const { extraEntropy: random, externalMu = false } = opts2;
      if (externalMu)
        abytesDoc(msg, CRH_BYTES, "mu");
      const ownRnd = random === false || random === void 0;
      const rnd = random === false ? new Uint8Array(32) : random === void 0 ? randomBytes3(signRandBytes) : random;
      abytesDoc(rnd, 32, "extraEntropy");
      const decoded = (() => {
        try {
          return secretCoder.decode(secretKey);
        } catch (error) {
          if (ownRnd)
            cleanBytes(rnd);
          throw error;
        }
      })();
      const [rho, _K, tr, s1, s2, t0] = decoded;
      const A = [];
      const xof = XOF1282(rho);
      for (let i = 0; i < K; i++) {
        const pv = [];
        for (let j = 0; j < L; j++)
          pv.push(RejNTTPoly(xof.get(j, i)));
        A.push(pv);
      }
      xof.clean();
      for (let i = 0; i < L; i++)
        crystals.NTT.encode(s1[i]);
      for (let i = 0; i < K; i++) {
        crystals.NTT.encode(s2[i]);
        crystals.NTT.encode(t0[i]);
      }
      const mu = externalMu ? msg : (
        // 6: µ ← H(tr||M, 512)
        //    ▷ Compute message representative µ
        shake2563.create({ dkLen: CRH_BYTES }).update(tr).update(msg).digest()
      );
      const rhoprime = shake2563.create({ dkLen: CRH_BYTES }).update(_K).update(rnd).update(mu).digest();
      if (ownRnd)
        cleanBytes(rnd);
      abytesDoc(rhoprime, CRH_BYTES);
      const x256 = XOF2562(rhoprime, ZCoder.bytesLen);
      main_loop: for (let kappa = 0; ; ) {
        const y = [];
        for (let i = 0; i < L; i++, kappa++)
          y.push(ZCoder.decode(x256.get(kappa & 255, kappa >> 8)()));
        const z = y.map((i) => crystals.NTT.encode(i.slice()));
        const w = [];
        for (let i = 0; i < K; i++) {
          const wi = newPoly(N2);
          for (let j = 0; j < L; j++)
            polyAdd(wi, MultiplyNTTs(A[i][j], z[j]));
          crystals.NTT.decode(wi);
          w.push(wi);
        }
        const w1 = w.map((j) => j.map(HighBits));
        const cTilde = shake2563.create({ dkLen: C_TILDE_BYTES }).update(mu).update(W1Vec.encode(w1)).digest();
        const cHat = crystals.NTT.encode(SampleInBall(cTilde));
        const cs1 = s1.map((i) => MultiplyNTTs(i, cHat));
        for (let i = 0; i < L; i++) {
          polyAdd(crystals.NTT.decode(cs1[i]), y[i]);
          if (polyChknorm(cs1[i], GAMMA1 - BETA)) {
            cleanBytes(cTilde, cs1, cHat, w1, w, z, y);
            continue main_loop;
          }
        }
        let cnt = 0;
        const h = [];
        for (let i = 0; i < K; i++) {
          const cs2 = crystals.NTT.decode(MultiplyNTTs(s2[i], cHat));
          const r0 = polySub(w[i], cs2).map(LowBits);
          if (polyChknorm(r0, GAMMA2 - BETA)) {
            cleanBytes(cTilde, cs1, cHat, w1, w, z, y, h, cs2, r0);
            continue main_loop;
          }
          const ct0 = crystals.NTT.decode(MultiplyNTTs(t0[i], cHat));
          if (polyChknorm(ct0, GAMMA2)) {
            cleanBytes(cTilde, cs1, cHat, w1, w, z, y, h, cs2, r0, ct0);
            continue main_loop;
          }
          polyAdd(r0, ct0);
          const hint = polyMakeHint(r0, w1[i]);
          h.push(hint.v);
          cnt += hint.cnt;
        }
        if (cnt > OMEGA) {
          cleanBytes(cTilde, cs1, cHat, w1, w, z, y, h);
          continue;
        }
        x256.clean();
        const res = sigCoder.encode([cTilde, cs1, h]);
        cleanBytes(cTilde, cs1, h, cHat, w1, w, z, y, rhoprime, s1, s2, t0, ...A);
        if (!externalMu)
          cleanBytes(mu);
        return res;
      }
      throw new Error("Unreachable code path reached, report this error");
    },
    verify: (sig, msg, publicKey, opts2 = {}) => {
      opts2 = validateInternalOpts(opts2, INTERNAL_VER_OPT_KEYS);
      const { externalMu = false } = opts2;
      if (externalMu)
        abytesDoc(msg, CRH_BYTES, "mu");
      const [rho, t1] = publicCoder.decode(publicKey);
      const tr = shake2563(publicKey, { dkLen: TR_BYTES });
      if (sig.length !== sigCoder.bytesLen)
        return false;
      const [cTilde, z, h] = sigCoder.decode(sig);
      if (h === false)
        return false;
      for (let i = 0; i < L; i++)
        if (polyChknorm(z[i], GAMMA1 - BETA))
          return false;
      const mu = externalMu ? msg : (
        // 7: µ ← H(tr||M, 512)
        shake2563.create({ dkLen: CRH_BYTES }).update(tr).update(msg).digest()
      );
      const c = crystals.NTT.encode(SampleInBall(cTilde));
      const zNtt = z.map((i) => i.slice());
      for (let i = 0; i < L; i++)
        crystals.NTT.encode(zNtt[i]);
      const wTick1 = [];
      const xof = XOF1282(rho);
      for (let i = 0; i < K; i++) {
        const ct12d = MultiplyNTTs(crystals.NTT.encode(polyShiftl(t1[i])), c);
        const Az = newPoly(N2);
        for (let j = 0; j < L; j++) {
          const aij = RejNTTPoly(xof.get(j, i));
          polyAdd(Az, MultiplyNTTs(aij, zNtt[j]));
        }
        const wApprox = crystals.NTT.decode(polySub(Az, ct12d));
        wTick1.push(polyUseHint(wApprox, h[i]));
      }
      xof.clean();
      const c2 = shake2563.create({ dkLen: C_TILDE_BYTES }).update(mu).update(W1Vec.encode(wTick1)).digest();
      for (const t of h) {
        const sum = t.reduce((acc, i) => acc + i, 0);
        if (!(sum <= OMEGA))
          return false;
      }
      for (const t of z)
        if (polyChknorm(t, GAMMA1 - BETA))
          return false;
      return equalBytes(cTilde, c2);
    }
  });
  return Object.freeze({
    info: Object.freeze({ type: "ml-dsa" }),
    internal,
    securityLevel,
    keygen: internal.keygen,
    lengths: internal.lengths,
    getPublicKey: internal.getPublicKey,
    sign: (msg, secretKey, opts2 = {}) => {
      opts2 = validateSigOpts(opts2);
      const M = getMessage(msg, opts2.context);
      const res = internal.sign(M, secretKey, {
        extraEntropy: opts2.extraEntropy,
        externalMu: false
      });
      cleanBytes(M);
      return res;
    },
    verify: (sig, msg, publicKey, opts2 = {}) => {
      opts2 = validateVerOpts(opts2);
      abytesDoc(sig, void 0, "signature");
      return internal.verify(sig, getMessage(msg, opts2.context), publicKey, { externalMu: false });
    },
    prehash: (hash) => {
      checkHash(hash, securityLevel);
      const rawHash = hash;
      return Object.freeze({
        info: Object.freeze({ type: "hashml-dsa" }),
        securityLevel,
        lengths: internal.lengths,
        keygen: internal.keygen,
        getPublicKey: internal.getPublicKey,
        sign: (msg, secretKey, opts2 = {}) => {
          opts2 = validateSigOpts(opts2);
          const M = getMessagePrehash(rawHash, msg, opts2.context);
          const res = internal.sign(M, secretKey, {
            extraEntropy: opts2.extraEntropy,
            externalMu: false
          });
          cleanBytes(M);
          return res;
        },
        verify: (sig, msg, publicKey, opts2 = {}) => {
          opts2 = validateVerOpts(opts2);
          abytesDoc(sig, void 0, "signature");
          return internal.verify(sig, getMessagePrehash(rawHash, msg, opts2.context), publicKey, {
            externalMu: false
          });
        }
      });
    }
  });
}
var ml_dsa65 = /* @__PURE__ */ (() => getDilithium({
  ...PARAMS[3],
  CRH_BYTES: 64,
  TR_BYTES: 64,
  C_TILDE_BYTES: 48,
  XOF128,
  XOF256,
  securityLevel: 192
}))();

// ts-mls/src/crypto/implementation/default/mlDsa65.ts
function verifyMlDsa65(publicKey, message, signature) {
  try {
    return ml_dsa65.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

// ts-mls/src/crypto/implementation/default/makeNobleSignatureImpl.ts
function rawEd25519ToPKCS8(rawKey) {
  const oid = new Uint8Array([6, 3, 43, 101, 112]);
  const innerOctetString = new Uint8Array([4, 32, ...rawKey]);
  const privateKeyField = new Uint8Array([4, 34, ...innerOctetString]);
  const algorithmSeq = new Uint8Array([48, 5, ...oid]);
  const version = new Uint8Array([2, 1, 0]);
  const content = new Uint8Array([...version, ...algorithmSeq, ...privateKeyField]);
  return new Uint8Array([48, content.length, ...content]);
}
async function makeNobleSignatureImpl(alg) {
  switch (alg) {
    case "Ed25519": {
      const subtle = globalThis.crypto?.subtle;
      if (subtle !== void 0) {
        return {
          async sign(signKey, message) {
            const keyData = signKey.length === 32 ? rawEd25519ToPKCS8(signKey) : signKey;
            const key = await subtle.importKey("pkcs8", toBufferSource(keyData), "Ed25519", false, ["sign"]);
            const sig = await subtle.sign("Ed25519", key, toBufferSource(message));
            return new Uint8Array(sig);
          },
          async verify(publicKey, message, signature) {
            const key = await subtle.importKey("raw", toBufferSource(publicKey), "Ed25519", false, ["verify"]);
            return subtle.verify("Ed25519", key, toBufferSource(signature), toBufferSource(message));
          },
          async keygen() {
            const keyPair = await subtle.generateKey("Ed25519", true, ["sign", "verify"]);
            const publicKeyBuffer = await subtle.exportKey("raw", keyPair.publicKey);
            const privateKeyBuffer = await subtle.exportKey("pkcs8", keyPair.privateKey);
            const publicKey = new Uint8Array(publicKeyBuffer);
            const signKey = new Uint8Array(privateKeyBuffer);
            return { signKey, publicKey };
          }
        };
      }
      try {
        const { ed25519 } = await Promise.resolve().then(() => __toESM(require_ed25519(), 1));
        return {
          async sign(signKey, message) {
            return ed25519.sign(message, signKey);
          },
          async verify(publicKey, message, signature) {
            return ed25519.verify(signature, message, publicKey);
          },
          async keygen() {
            const signKey = ed25519.utils.randomSecretKey();
            return { signKey, publicKey: ed25519.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@noble/curves' is not installed. Please install it to use this feature."
        );
      }
    }
    case "Ed448":
      try {
        const { ed448 } = await Promise.resolve().then(() => __toESM(require_ed448(), 1));
        return {
          async sign(signKey, message) {
            return ed448.sign(message, signKey);
          },
          async verify(publicKey, message, signature) {
            return ed448.verify(signature, message, publicKey);
          },
          async keygen() {
            const signKey = ed448.utils.randomSecretKey();
            return { signKey, publicKey: ed448.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@noble/curves' is not installed. Please install it to use this feature."
        );
      }
    case "P256":
      try {
        const { p256 } = await Promise.resolve().then(() => __toESM(require_nist(), 1));
        return {
          async sign(signKey, message) {
            return p256.sign(message, signKey, { prehash: true, format: "der", lowS: false });
          },
          async verify(publicKey, message, signature) {
            return p256.verify(signature, message, publicKey, { prehash: true, format: "der", lowS: false });
          },
          async keygen() {
            const signKey = p256.utils.randomSecretKey();
            return { signKey, publicKey: p256.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@noble/curves' is not installed. Please install it to use this feature."
        );
      }
    case "P384":
      try {
        const { p384 } = await Promise.resolve().then(() => __toESM(require_nist(), 1));
        return {
          async sign(signKey, message) {
            return p384.sign(message, signKey, { prehash: true, format: "der", lowS: false });
          },
          async verify(publicKey, message, signature) {
            return p384.verify(signature, message, publicKey, { prehash: true, format: "der", lowS: false });
          },
          async keygen() {
            const signKey = p384.utils.randomSecretKey();
            return { signKey, publicKey: p384.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@noble/curves' is not installed. Please install it to use this feature."
        );
      }
    case "P521":
      try {
        const { p521 } = await Promise.resolve().then(() => __toESM(require_nist(), 1));
        return {
          async sign(signKey, message) {
            return p521.sign(message, signKey, { prehash: true, format: "der", lowS: false });
          },
          async verify(publicKey, message, signature) {
            return p521.verify(signature, message, publicKey, { prehash: true, format: "der", lowS: false });
          },
          async keygen() {
            const signKey = p521.utils.randomSecretKey();
            return { signKey, publicKey: p521.getPublicKey(signKey) };
          }
        };
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@noble/curves' is not installed. Please install it to use this feature."
        );
      }
    case "ML-DSA-65":
      return {
        async sign(signKey, message) {
          return ml_dsa65.sign(message, signKey);
        },
        async verify(publicKey, message, signature) {
          return verifyMlDsa65(publicKey, message, signature);
        },
        async keygen() {
          const { publicKey, secretKey } = ml_dsa65.keygen();
          return { signKey: secretKey, publicKey };
        }
      };
    case "ML-DSA-87":
      try {
        const { ml_dsa87 } = await Promise.resolve().then(() => __toESM(require_ml_dsa(), 1));
        return {
          async sign(signKey, message) {
            return ml_dsa87.sign(message, signKey);
          },
          async verify(publicKey, message, signature) {
            return ml_dsa87.verify(signature, message, publicKey);
          },
          async keygen() {
            const keys = ml_dsa87.keygen(crypto.getRandomValues(new Uint8Array(32)));
            return { signKey: keys.secretKey, publicKey: keys.publicKey };
          }
        };
      } catch (err) {
        throw new DependencyError(
          "Optional dependency '@noble/post-quantum' is not installed. Please install it to use this feature."
        );
      }
  }
}

// ts-mls/src/crypto/implementation/default/provider.ts
var defaultCryptoProvider = {
  async getCiphersuiteImpl(cs) {
    const sc = crypto.subtle;
    return {
      kdf: makeKdfImpl(makeKdf(cs.hpke.kdf)),
      hash: makeHashImpl(sc, cs.hash),
      signature: await makeNobleSignatureImpl(cs.signature),
      hpke: await makeHpke(cs.hpke),
      rng: defaultRng,
      name: cs.name
    };
  }
};

// ts-mls/src/crypto/getCiphersuiteImpl.ts
async function getCiphersuiteImpl(cs, provider = defaultCryptoProvider) {
  return provider.getCiphersuiteImpl(cs);
}

// ts-mls/src/message.ts
var mlsPublicMessageEncoder = contramapBufferEncoders(
  [wireformatEncoder, publicMessageEncoder],
  (msg) => [msg.wireformat, msg.publicMessage]
);
var encodeMlsPublicMessage = encode(mlsPublicMessageEncoder);
var mlsWelcomeEncoder = contramapBufferEncoders(
  [wireformatEncoder, welcomeEncoder],
  (wm) => [wm.wireformat, wm.welcome]
);
var encodeMlsWelcome = encode(mlsWelcomeEncoder);
var mlsPrivateMessageEncoder = contramapBufferEncoders(
  [wireformatEncoder, privateMessageEncoder],
  (pm) => [pm.wireformat, pm.privateMessage]
);
var encodeMlsPrivateMessage = encode(mlsPrivateMessageEncoder);
var mlsGroupInfoEncoder = contramapBufferEncoders(
  [wireformatEncoder, groupInfoEncoder],
  (gi) => [gi.wireformat, gi.groupInfo]
);
var encodeMlsGroupInfo = encode(mlsGroupInfoEncoder);
var mlsKeyPackageEncoder = contramapBufferEncoders(
  [wireformatEncoder, keyPackageEncoder],
  (kp) => [kp.wireformat, kp.keyPackage]
);
var encodeMlsKeyPackage = encode(mlsKeyPackageEncoder);
var mlsMessageContentEncoder = (mc) => {
  switch (mc.wireformat) {
    case "mls_public_message":
      return mlsPublicMessageEncoder(mc);
    case "mls_welcome":
      return mlsWelcomeEncoder(mc);
    case "mls_private_message":
      return mlsPrivateMessageEncoder(mc);
    case "mls_group_info":
      return mlsGroupInfoEncoder(mc);
    case "mls_key_package":
      return mlsKeyPackageEncoder(mc);
  }
};
var encodeMlsMessageContent = encode(mlsMessageContentEncoder);
var decodeMlsMessageContent = flatMapDecoder(
  decodeWireformat,
  (wireformat) => {
    switch (wireformat) {
      case "mls_public_message":
        return mapDecoder(decodePublicMessage, (publicMessage) => ({ wireformat, publicMessage }));
      case "mls_welcome":
        return mapDecoder(decodeWelcome, (welcome) => ({ wireformat, welcome }));
      case "mls_private_message":
        return mapDecoder(decodePrivateMessage, (privateMessage) => ({ wireformat, privateMessage }));
      case "mls_group_info":
        return mapDecoder(decodeGroupInfo, (groupInfo) => ({ wireformat, groupInfo }));
      case "mls_key_package":
        return mapDecoder(decodeKeyPackage, (keyPackage) => ({ wireformat, keyPackage }));
    }
  }
);
var mlsMessageEncoder = contramapBufferEncoders(
  [protocolVersionEncoder, mlsMessageContentEncoder],
  (w) => [w.version, w]
);
var encodeMlsMessage = encode(mlsMessageEncoder);
var decodeMlsMessage = mapDecoders(
  [decodeProtocolVersion, decodeMlsMessageContent],
  (version, mc) => ({ ...mc, version })
);
export {
  UnavailableGenerationError,
  createApplicationMessage,
  createCommit,
  createGroup,
  decodeMlsMessage,
  defaultClientConfig,
  emptyPskIndex,
  encodeMlsMessage,
  generateKeyPackage,
  getCiphersuiteFromName,
  getCiphersuiteImpl,
  joinGroupWithExtensions,
  makeKeyPackageRef,
  unprotectPrivateMessage,
  verifyKeyPackage,
  verifyLeafNodeSignatureKeyPackage
};
