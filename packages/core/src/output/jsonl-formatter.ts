/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import stripAnsi from 'strip-ansi';
import type { ToolResultDisplay } from '../tools/tools.js';

export interface JsonlEvent {
  timestamp: string;
  type: 'content' | 'tool_call' | 'tool_response' | 'error' | 'finished';
  data: {
    text?: string;
    name?: string;
    args?: Record<string, unknown>;
    status?: 'pending' | 'executing' | 'success' | 'error';
    result?: string | object;
    error?: {
      message: string;
      type: string;
    };
    reason?: string;
  };
}

export class JsonlFormatter {
  /**
   * Format an event as a single JSONL line
   */
  formatLine(event: Omit<JsonlEvent, 'timestamp'>): string {
    const fullEvent: JsonlEvent = {
      timestamp: new Date().toISOString(),
      ...event,
    };

    // Strip ANSI codes from text content
    if (fullEvent.data.text) {
      fullEvent.data.text = stripAnsi(fullEvent.data.text);
    }

    if (fullEvent.data.result && typeof fullEvent.data.result === 'string') {
      fullEvent.data.result = stripAnsi(fullEvent.data.result);
    }

    return JSON.stringify(fullEvent) + '\n';
  }

  /**
   * Format a content event
   */
  formatContent(text: string): string {
    return this.formatLine({
      type: 'content',
      data: { text },
    });
  }

  /**
   * Format a tool call request event
   */
  formatToolCallRequest(name: string, args: Record<string, unknown>): string {
    return this.formatLine({
      type: 'tool_call',
      data: {
        name,
        args,
        status: 'pending',
      },
    });
  }

  /**
   * Format a tool call execution start event
   */
  formatToolCallExecuting(name: string): string {
    return this.formatLine({
      type: 'tool_call',
      data: {
        name,
        status: 'executing',
      },
    });
  }

  /**
   * Format a tool call response event
   */
  formatToolCallResponse(
    name: string,
    success: boolean,
    resultDisplay?: ToolResultDisplay,
    error?: Error,
  ): string {
    const data: JsonlEvent['data'] = {
      name,
      status: success ? 'success' : 'error',
    };

    if (resultDisplay) {
      if (typeof resultDisplay === 'string') {
        data.result = resultDisplay;
      } else if ('fileDiff' in resultDisplay) {
        // FileDiff type
        data.result = {
          type: 'file_diff',
          fileName: resultDisplay.fileName,
          diffStat: resultDisplay.diffStat,
        };
      } else {
        // AnsiOutput type - convert to plain text
        data.result = '[ANSI output]';
      }
    }

    if (error) {
      data.error = {
        message: stripAnsi(error.message),
        type: error.constructor.name,
      };
    }

    return this.formatLine({
      type: 'tool_response',
      data,
    });
  }

  /**
   * Format an error event
   */
  formatError(error: Error): string {
    return this.formatLine({
      type: 'error',
      data: {
        error: {
          message: stripAnsi(error.message),
          type: error.constructor.name,
        },
      },
    });
  }

  /**
   * Format a finished event
   */
  formatFinished(reason?: string): string {
    return this.formatLine({
      type: 'finished',
      data: {
        reason,
      },
    });
  }
}