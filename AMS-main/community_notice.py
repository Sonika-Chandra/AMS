"""Community announcements and authenticated attachments."""
from datetime import datetime, timezone
from hmac import compare_digest
from io import BytesIO
from pathlib import Path
from secrets import token_hex

from flask import (
    Blueprint, abort, jsonify, render_template, request, send_file,
    send_from_directory, session, url_for,
)
from flask_login import current_user, login_required
from werkzeug.utils import secure_filename

from extensions import db


MAX_ATTACHMENTS = 5
MAX_BYTES = 5 * 1024 * 1024
FILE_TYPES = {
    ".jpg", ".jpeg", ".png", ".gif", ".webp", ".pdf", ".doc", ".docx",
    ".xls", ".xlsx", ".csv", ".ppt", ".pptx", ".txt",
}
IMAGE_TYPES = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
    ".gif": "image/gif", ".webp": "image/webp",
}


class CommunityAnnouncement(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(150), nullable=False)
    message = db.Column(db.Text, nullable=False)
    published_at = db.Column(db.DateTime, nullable=False)
    attachments = db.relationship("CommunityAttachment", cascade="all, delete-orphan",
                                  lazy="selectin", order_by="CommunityAttachment.id")


class CommunityAttachment(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    announcement_id = db.Column(db.ForeignKey("community_announcement.id"), nullable=False, index=True)
    filename = db.Column(db.String(255), nullable=False)
    content = db.deferred(db.Column(db.LargeBinary(length=MAX_BYTES), nullable=False))


def create_community_notice(*, admin_role):
    bp = Blueprint("community_notice", __name__, url_prefix="/community-notice-board")

    @bp.before_request
    def restrict_guard_access():
        if current_user.is_authenticated and current_user.role == "guard":
            abort(403)

    def verify_admin_request():
        if current_user.role != admin_role:
            abort(403)
        token = session.get("notice_csrf")
        provided = request.headers.get("X-CSRF-Token", "")
        if not token or not compare_digest(token.encode(), provided.encode()):
            abort(403)

    @bp.after_request
    def protect_response(response):
        response.cache_control.no_store = True
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @bp.get("")
    @login_required
    def board():
        return render_template("community_notice.html")

    @bp.get("/maintenance.css")
    def stylesheet():
        return send_from_directory(Path(bp.root_path) / "static" / "css", "maintenance.css")

    @bp.get("/announcements")
    @login_required
    def feed():
        can_publish = current_user.role == admin_role
        if can_publish and "notice_csrf" not in session:
            session["notice_csrf"] = token_hex(32)

        query = db.select(CommunityAnnouncement).order_by(CommunityAnnouncement.id.desc()).limit(21)
        before = request.args.get("before", type=int)
        if before is not None:
            query = query.where(CommunityAnnouncement.id < before)
        rows = db.session.scalars(query).all()
        return jsonify(
            can_publish=can_publish,
            csrf_token=session.get("notice_csrf") if can_publish else None,
            announcements=[{
                "id": row.id,
                "title": row.title,
                "message": row.message,
                "published_at": row.published_at.replace(tzinfo=timezone.utc).isoformat(),
                "attachments": [{
                    "name": attachment.filename,
                    "url": url_for(".download", attachment_id=attachment.id),
                    "preview": url_for(".download", attachment_id=attachment.id, preview=1)
                    if Path(attachment.filename).suffix.lower() in IMAGE_TYPES else None,
                } for attachment in row.attachments],
            } for row in rows[:20]],
            before=rows[19].id if len(rows) > 20 else None,
        )

    @bp.post("/announcements")
    @login_required
    def publish():
        verify_admin_request()

        if request.content_length is not None and request.content_length > MAX_BYTES:
            return jsonify(error="The full post must be under 5 MB."), 413

        title = request.form.get("title", "").strip()
        message = request.form.get("message", "").strip()
        if not 1 <= len(title) <= 150 or not 1 <= len(message) <= 10000:
            return jsonify(error="Enter a title of up to 150 characters and a message of up to 10,000."), 400

        uploads = [file for file in request.files.getlist("attachments") if file.filename]
        if len(uploads) > MAX_ATTACHMENTS:
            return jsonify(error="Choose up to five attachments per post."), 400

        announcement = CommunityAnnouncement(title=title, message=message,
                                             published_at=datetime.now(timezone.utc).replace(tzinfo=None))
        remaining = MAX_BYTES
        for upload in uploads:
            filename = secure_filename(upload.filename)
            if len(filename) > 255 or Path(filename).suffix.lower() not in FILE_TYPES:
                return jsonify(error="Select a supported image, Office document, PDF, CSV, or text file."), 400
            content = upload.stream.read(remaining + 1)
            if len(content) > remaining:
                return jsonify(error="The full post must be under 5 MB."), 413
            if not content:
                return jsonify(error="Attachments must contain data."), 400
            remaining -= len(content)
            announcement.attachments.append(CommunityAttachment(filename=filename, content=content))

        db.session.add(announcement)
        db.session.commit()
        return jsonify(published=True), 201

    @bp.delete("/announcements/<int:announcement_id>")
    @login_required
    def delete_announcement(announcement_id):
        verify_admin_request()
        announcement = db.get_or_404(CommunityAnnouncement, announcement_id)
        db.session.delete(announcement)
        db.session.commit()
        return jsonify(deleted=True)

    @bp.get("/attachments/<int:attachment_id>")
    @login_required
    def download(attachment_id):
        attachment = db.get_or_404(CommunityAttachment, attachment_id)
        image_type = IMAGE_TYPES.get(Path(attachment.filename).suffix.lower())
        preview = request.args.get("preview") == "1" and image_type is not None
        return send_file(BytesIO(attachment.content), download_name=attachment.filename,
                         as_attachment=not preview, mimetype=image_type if preview else "application/octet-stream")

    @bp.errorhandler(413)
    def upload_too_large(_error):
        return jsonify(error="The full post must be under 5 MB."), 413

    return bp
