// @ts-nocheck
import MessageContent from './messageContent'
import MessagePayload from './messagePayload';
import MessageContentType from './messageContentType';
import { encodeQuote, parseQuote, type QuoteInfo } from './quote';

export default class TextMessageContent extends MessageContent {
    content;
    // 引用的消息（QuoteInfo），没有引用时为 null；编码在 payload.content 里，见 quote.ts
    quote = null;

    constructor(content: string, mentionedType: number = 0, mentionedTargets: string[] = [], quote: QuoteInfo | null = null) {
        super(MessageContentType.Text, mentionedType, mentionedTargets);
        this.content = content;
        this.quote = quote;
    }

    digest() {
        return this.content;
    }

    encode() {
        let payload = super.encode();
        payload.searchableContent = this.content;
        if (this.quote) {
            payload.content = encodeQuote(this.quote);
        }
        return payload;
    };

    decode(payload) {
        super.decode(payload);
        this.content = payload.searchableContent;
        this.quote = parseQuote(payload.content);
    }


}
