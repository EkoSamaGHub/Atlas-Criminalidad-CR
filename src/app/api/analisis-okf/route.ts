/**
 * /api/analisis-okf
 *
 * Analyze crime data with OKF-grounded context.
 *
 * Query params:
 * - question: The question to ask about crime data
 *
 * Example: /api/analisis-okf?question=Which+province+has+the+most+homicides
 */

import { NextRequest, NextResponse } from 'next/server';
import { loadOKFBundle, createGroundedPrompt } from '@/lib/okf-loader';
import { Anthropic } from '@anthropic-ai/sdk';

const client = new Anthropic();

export async function GET(request: NextRequest) {
  const question = request.nextUrl.searchParams.get('question');

  if (!question) {
    return NextResponse.json(
      { error: 'Missing question parameter' },
      { status: 400 }
    );
  }

  try {
    // Load OKF bundle
    const okf = loadOKFBundle('./knowledge/costa-rica-oij');

    if (okf.markdown === '') {
      return NextResponse.json(
        { error: 'OKF bundle not found. Run: python scripts/generate_okf.py' },
        { status: 500 }
      );
    }

    // Create grounded prompt
    const prompt = createGroundedPrompt(question, okf.markdown);

    // Call Claude API
    const response = await client.messages.create({
      model: 'claude-opus-4-1',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
    });

    const answer =
      response.content[0].type === 'text'
        ? response.content[0].text
        : 'Unable to generate response';

    return NextResponse.json({
      question,
      answer,
      okf_files_loaded: okf.files.length,
      metadata: {
        generated_at: new Date().toISOString(),
        model: 'claude-opus-4-1',
      },
    });
  } catch (error) {
    console.error('Error analyzing crime data:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
