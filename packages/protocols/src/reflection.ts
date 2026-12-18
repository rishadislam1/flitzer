/** Asks a gRPC server to describe itself (grpc.reflection v1, or v1alpha). */
import * as grpc from '@grpc/grpc-js'
import * as protoLoader from '@grpc/proto-loader'
import protobuf from 'protobufjs'
import descriptor from 'protobufjs/ext/descriptor/index.js'
import { ProtocolError } from './session'

/** The part of reflection.proto a client needs. */
const PROTO = `
syntax = "proto3";
message ServerReflectionRequest {
  string host = 1;
  oneof message_request {
    string file_by_filename = 3;
    string file_containing_symbol = 4;
    string list_services = 7;
  }
}
message ServerReflectionResponse {
  oneof message_response {
    FileDescriptorResponse file_descriptor_response = 4;
    ListServiceResponse list_services_response = 6;
    ErrorResponse error_response = 7;
  }
}
message FileDescriptorResponse { repeated bytes file_descriptor_proto = 1; }
message ListServiceResponse { repeated ServiceResponse service = 1; }
message ServiceResponse { string name = 1; }
message ErrorResponse { int32 error_code = 1; string error_message = 2; }
`

const MAX_FILES = 500
const root = protobuf.parse(PROTO, { keepCase: true }).root
const Request = root.lookupType('ServerReflectionRequest')
const Response = root.lookupType('ServerReflectionResponse')

interface Answer {
  file_descriptor_response?: { file_descriptor_proto: Uint8Array[] }
  list_services_response?: { service: { name: string }[] }
  error_response?: { error_message: string }
}

/** One question at a time over the bidirectional reflection stream. */
function converse(client: grpc.Client, version: string, metadata: grpc.Metadata, deadline: Date) {
  const stream = client.makeBidiStreamRequest<object, Answer>(
    `/grpc.reflection.${version}.ServerReflection/ServerReflectionInfo`,
    (value) => Buffer.from(Request.encode(Request.fromObject(value)).finish()),
    (bytes) => Response.toObject(Response.decode(bytes)) as Answer,
    metadata,
    { deadline },
  )
  let waiting: { resolve: (answer: Answer) => void; reject: (error: Error) => void } | undefined
  let failure: Error | undefined
  stream.on('data', (answer: Answer) => waiting?.resolve(answer))
  stream.on('error', (error) => {
    failure = error
    waiting?.reject(error)
  })
  stream.on('end', () => waiting?.reject(new ProtocolError('Reflection ended unexpectedly.')))

  return {
    ask(question: object): Promise<Answer> {
      return new Promise((resolve, reject) => {
        if (failure) return reject(failure)
        waiting = { resolve, reject }
        stream.write(question)
      })
    },
    close: () => stream.end(),
  }
}

async function load(
  client: grpc.Client,
  version: string,
  metadata: grpc.Metadata,
  deadline: Date,
): Promise<protoLoader.PackageDefinition> {
  const talk = converse(client, version, metadata, deadline)
  try {
    const listed = await talk.ask({ list_services: '*' })
    if (!listed.list_services_response) {
      throw new ProtocolError(listed.error_response?.error_message ?? 'Reflection failed.')
    }
    const files = new Map<string, descriptor.IFileDescriptorProto>()
    const wanted: object[] = listed.list_services_response.service
      .filter((service) => !service.name.startsWith('grpc.reflection.'))
      .map((service) => ({ file_containing_symbol: service.name }))
    const asked = new Set<string>()

    while (wanted.length) {
      const answer = await talk.ask(wanted.shift()!)
      if (!answer.file_descriptor_response) {
        throw new ProtocolError(answer.error_response?.error_message ?? 'Reflection failed.')
      }
      for (const bytes of answer.file_descriptor_response.file_descriptor_proto) {
        const file = descriptor.FileDescriptorProto.decode(bytes) as descriptor.IFileDescriptorProto
        files.set(file.name!, file)
        if (files.size > MAX_FILES) throw new ProtocolError('The server describes too many files.')
      }
      for (const file of files.values()) {
        for (const name of file.dependency ?? []) {
          if (files.has(name) || asked.has(name)) continue
          asked.add(name)
          wanted.push({ file_by_filename: name })
        }
      }
    }
    const set = descriptor.FileDescriptorSet.encode({ file: [...files.values()] }).finish()
    return protoLoader.loadFileDescriptorSetFromBuffer(Buffer.from(set), LOAD_OPTIONS)
  } finally {
    talk.close()
  }
}

export const LOAD_OPTIONS: protoLoader.Options = {
  keepCase: true,
  longs: String,
  enums: String,
  bytes: String,
  defaults: true,
  oneofs: true,
}

export async function reflect(
  client: grpc.Client,
  metadata: grpc.Metadata,
  timeoutMs: number,
): Promise<protoLoader.PackageDefinition> {
  const deadline = new Date(Date.now() + (timeoutMs || 30_000))
  try {
    return await load(client, 'v1', metadata, deadline)
  } catch (error) {
    if ((error as grpc.ServiceError).code !== grpc.status.UNIMPLEMENTED) throw error
  }
  try {
    return await load(client, 'v1alpha', metadata, deadline)
  } catch (error) {
    if ((error as grpc.ServiceError).code === grpc.status.UNIMPLEMENTED) {
      throw new ProtocolError(
        'This server does not offer reflection. Choose its .proto file instead.',
      )
    }
    throw error
  }
}
