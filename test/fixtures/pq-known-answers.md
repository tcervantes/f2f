# Post-quantum known-answer fixtures

[hpke-pq-05-ml-kem-768.json](hpke-pq-05-ml-kem-768.json) records the recipient input and keys, encapsulation and shared secret from Appendix A.2.1 of [draft-ietf-hpke-pq-05](https://datatracker.ietf.org/doc/html/draft-ietf-hpke-pq-05#appendix-A.2.1). The HPKE `DeriveKeyPair` function applies to the ML-KEM-768 KEM independently of the surrounding KDF and AEAD choices. The live OpenSSL exchange uses HKDF-SHA384 and AES-256-GCM for the MLS 0x0021 profile.

[openssl-ml-dsa-65.json](openssl-ml-dsa-65.json) records pure FIPS 204 signatures made with OpenSSL 4.1.0 over the same synthetic message with an empty context and with the context `synthetic context`. To reproduce the signatures, generate the key with the public synthetic seed and use deterministic signing.

```sh
seed=000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f
openssl genpkey -algorithm ML-DSA-65 -pkeyopt "hexseed:$seed" -out key.pem
printf '%s' 'face-to-face-text pure ML-DSA-65 verification fixture' > message.bin
openssl pkey -in key.pem -pubout -outform DER -out public.der
openssl pkeyutl -sign -rawin -inkey key.pem -in message.bin \
  -pkeyopt deterministic:1 -out signature.bin
openssl pkeyutl -sign -rawin -inkey key.pem -in message.bin \
  -pkeyopt deterministic:1 -pkeyopt hexcontext-string:73796e74686574696320636f6e74657874 \
  -out signature-with-context.bin
```

The raw public key is the final 1952 bytes of the SubjectPublicKeyInfo DER. Fixture fields encode bytes as hex.
