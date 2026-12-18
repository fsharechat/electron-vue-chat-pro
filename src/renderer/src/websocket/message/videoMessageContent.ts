// @ts-nocheck
import MediaMessageContent from './mediaMessageContent'
import MessageContentMediaType from './messageContentMediaType';
import MessageContentType from './messageContentType';

export default class VideoMessageContent extends MediaMessageContent {
    // base64 encoded
    thumbnail;
    // 视频时长（秒），放在 payload.content 的 JSON 里：{"duration": 秒}，与 Android / iOS 一致；旧消息没有，为 0
    duration = 0;
    constructor(fileOrLocalPath, remotePath, thumbnail) {
        super(MessageContentType.Video, MessageContentMediaType.Video, fileOrLocalPath, remotePath);
        this.thumbnail = thumbnail;
    }

    digest() {
        return '[视频]';
    }

    encode() {
        let payload = super.encode();
        payload.binaryContent = this.thumbnail;
        payload.mediaType = MessageContentMediaType.Video;
        payload.content = JSON.stringify({ duration: this.duration || 0 });
        return payload;
    };

    decode(payload) {
        super.decode(payload);
        this.thumbnail = payload.binaryContent;
        this.duration = 0;
        try {
            const d = Number(JSON.parse(payload.content || '{}').duration);
            if (Number.isFinite(d) && d > 0) this.duration = Math.round(d);
        } catch { /* 旧消息没有 JSON content */ }
    }
}