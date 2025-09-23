/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Config, ToolCallRequestInfo } from '@google/gemini-cli-core';
import {
  executeToolCall,
  shutdownTelemetry,
  isTelemetrySdkInitialized,
  GeminiEventType,
  parseAndFormatApiError,
  FatalInputError,
  FatalTurnLimitedError,
  promptIdContext,
  OutputFormat,
  JsonFormatter,
  JsonlFormatter,
  uiTelemetryService,
} from '@google/gemini-cli-core';
import type { Content, Part } from '@google/genai';

import { ConsolePatcher } from './ui/utils/ConsolePatcher.js';
import { handleAtCommand } from './ui/hooks/atCommandProcessor.js';

export async function runNonInteractive(
  config: Config,
  input: string,
  prompt_id: string,
): Promise<void> {
  return promptIdContext.run(prompt_id, async () => {
    const consolePatcher = new ConsolePatcher({
      stderr: true,
      debugMode: config.getDebugMode(),
    });

    const isJsonl = config.getOutputFormat() === OutputFormat.JSONL;
    const jsonlFormatter = isJsonl ? new JsonlFormatter() : null;

    try {
      consolePatcher.patch();
      // Handle EPIPE errors when the output is piped to a command that closes early.
      process.stdout.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EPIPE') {
          // Exit gracefully if the pipe is closed.
          process.exit(0);
        }
      });

      const geminiClient = config.getGeminiClient();

      const abortController = new AbortController();

      const { processedQuery, shouldProceed } = await handleAtCommand({
        query: input,
        config,
        addItem: (_item, _timestamp) => 0,
        onDebugMessage: () => {},
        messageId: Date.now(),
        signal: abortController.signal,
      });

      if (!shouldProceed || !processedQuery) {
        // An error occurred during @include processing (e.g., file not found).
        // The error message is already logged by handleAtCommand.
        throw new FatalInputError(
          'Exiting due to an error processing the @ command.',
        );
      }

      let currentMessages: Content[] = [
        { role: 'user', parts: processedQuery as Part[] },
      ];

      let turnCount = 0;
      while (true) {
        turnCount++;
        if (
          config.getMaxSessionTurns() >= 0 &&
          turnCount > config.getMaxSessionTurns()
        ) {
          throw new FatalTurnLimitedError(
            'Reached max session turns for this session. Increase the number of turns by specifying maxSessionTurns in settings.json.',
          );
        }
        const toolCallRequests: ToolCallRequestInfo[] = [];
        let responseText = '';

        const responseStream = geminiClient.sendMessageStream(
          currentMessages[0]?.parts || [],
          abortController.signal,
          prompt_id,
        );

        for await (const event of responseStream) {
          if (abortController.signal.aborted) {
            console.error('Operation cancelled.');
            return;
          }

          if (event.type === GeminiEventType.Content) {
            if (config.getOutputFormat() === OutputFormat.JSON) {
              responseText += event.value;
            } else if (jsonlFormatter) {
              process.stdout.write(jsonlFormatter.formatContent(event.value));
            } else {
              process.stdout.write(event.value);
            }
          } else if (event.type === GeminiEventType.ToolCallRequest) {
            if (jsonlFormatter) {
              process.stdout.write(
                jsonlFormatter.formatToolCallRequest(event.value.name, event.value.args)
              );
            }
            toolCallRequests.push(event.value);
          }
        }

        if (toolCallRequests.length > 0) {
          const toolResponseParts: Part[] = [];
          for (const requestInfo of toolCallRequests) {
            if (jsonlFormatter) {
              process.stdout.write(
                jsonlFormatter.formatToolCallExecuting(requestInfo.name)
              );
            }

            const toolResponse = await executeToolCall(
              config,
              requestInfo,
              abortController.signal,
            );

            if (jsonlFormatter) {
              // Extract the actual result from responseParts
              let actualResult: string | undefined;

              // Only check if we have responseParts
              if (toolResponse.responseParts && toolResponse.responseParts.length > 0) {
                const firstPart = toolResponse.responseParts[0];

                if ('functionResponse' in firstPart && firstPart.functionResponse) {
                  // Get the actual output field from the response
                  const response = firstPart.functionResponse.response;
                  if (response && typeof response === 'object' && 'output' in response) {
                    actualResult = typeof response['output'] === 'string'
                      ? response['output']
                      : JSON.stringify(response['output']);
                  } else {
                    actualResult = JSON.stringify(response);
                  }
                } else if ('text' in firstPart) {
                  actualResult = firstPart.text;
                }
              }

              // Use actualResult if we have it, otherwise fall back to resultDisplay
              const result = actualResult !== undefined ? actualResult : toolResponse.resultDisplay;

              process.stdout.write(
                jsonlFormatter.formatToolCallResponse(
                  requestInfo.name,
                  !toolResponse.error,
                  result,
                  toolResponse.error,
                )
              );
            }

            if (toolResponse.error) {
              console.error(
                `Error executing tool ${requestInfo.name}: ${toolResponse.resultDisplay || toolResponse.error.message}`,
              );
            }

            if (toolResponse.responseParts) {
              toolResponseParts.push(...toolResponse.responseParts);
            }
          }
          currentMessages = [{ role: 'user', parts: toolResponseParts }];
        } else {
          if (config.getOutputFormat() === OutputFormat.JSON) {
            const formatter = new JsonFormatter();
            const stats = uiTelemetryService.getMetrics();
            process.stdout.write(formatter.format(responseText, stats));
          } else if (jsonlFormatter) {
            process.stdout.write(jsonlFormatter.formatFinished('completed'));
          } else {
            process.stdout.write('\n'); // Ensure a final newline
          }
          return;
        }
      }
    } catch (error) {
      if (jsonlFormatter && error instanceof Error) {
        process.stdout.write(jsonlFormatter.formatError(error));
      }
      console.error(
        parseAndFormatApiError(
          error,
          config.getContentGeneratorConfig()?.authType,
        ),
      );
      throw error;
    } finally {
      consolePatcher.cleanup();
      if (isTelemetrySdkInitialized()) {
        await shutdownTelemetry(config);
      }
    }
  });
}
