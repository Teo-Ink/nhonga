# ─────────────────────────────────────────────────────────────────────────────
# Company website of TC Consultoria e Soluções (the company behind Nhonga).
#
# One static page in a private S3 bucket, served only through CloudFront
# (origin access control), at tcconsultoria.co.mz and www. DNS for the domain is
# on Cloudflare: both names are CNAMEs to this distribution, "DNS only".
# The page itself lives in the repo (sites/tcconsultoria/), so a change to it
# goes through a pull request and is published by the next Terraform apply.
# ─────────────────────────────────────────────────────────────────────────────

variable "project" { type = string }
variable "environment" { type = string }
variable "site_dir" {
  description = "Folder in the repo with the site's files (index.html)."
  type        = string
}
variable "price_class" {
  # PriceClass_All includes the Johannesburg edge, the closest to Mozambique.
  type    = string
  default = "PriceClass_All"
}

variable "domain_names" {
  # The first one is the main address. Empty: only *.cloudfront.net answers.
  type    = list(string)
  default = []
}
variable "certificate_arn" {
  description = "ACM certificate in us-east-1 that covers domain_names."
  type        = string
  default     = null
}

locals {
  name          = "${var.project}-${var.environment}-tc-site"
  custom_domain = length(var.domain_names) > 0
}

data "aws_caller_identity" "current" {}

resource "aws_s3_bucket" "site" {
  bucket = "${local.name}-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket                  = aws_s3_bucket.site.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "site" {
  bucket = aws_s3_bucket.site.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# A public web page: SSE-S3 is enough, a customer-managed key adds nothing.
#trivy:ignore:AWS-0132
resource "aws_s3_bucket_server_side_encryption_configuration" "site" {
  bucket = aws_s3_bucket.site.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# Earlier versions of the page stay recoverable for 30 days.
resource "aws_s3_bucket_versioning" "site" {
  bucket = aws_s3_bucket.site.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "site" {
  bucket = aws_s3_bucket.site.id
  rule {
    id     = "expire-old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

# The page. A short browser and edge cache (5 minutes), so a new version is
# visible a few minutes after the apply without an invalidation.
resource "aws_s3_object" "index" {
  bucket        = aws_s3_bucket.site.id
  key           = "index.html"
  source        = "${var.site_dir}/index.html"
  etag          = filemd5("${var.site_dir}/index.html")
  content_type  = "text/html; charset=utf-8"
  cache_control = "public, max-age=300"
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = local.name
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# AWS managed policy "CachingOptimized": honours the object's Cache-Control.
data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

# The page carries its own styles, script, font and images inline, and loads
# nothing from other hosts, so the content security policy can be strict.
resource "aws_cloudfront_response_headers_policy" "site" {
  name = local.name

  security_headers_config {
    content_security_policy {
      content_security_policy = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
      override                = true
    }
    strict_transport_security {
      access_control_max_age_sec = 31536000
      include_subdomains         = true
      override                   = true
    }
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
  }
}

# A public, read-only static page (GET/HEAD) from a private bucket: no WAF
# needed.
#trivy:ignore:AWS-0011
#trivy:ignore:AWS-0013
#trivy:ignore:AWS-0010
resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  comment             = "${local.name}: tcconsultoria.co.mz company website"
  price_class         = var.price_class
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  aliases             = var.domain_names

  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_id                = "site"
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  default_cache_behavior {
    target_origin_id           = "site"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id
  }

  # A single-page site: any unknown address shows the page.
  custom_error_response {
    error_code         = 403
    response_code      = 200
    response_page_path = "/index.html"
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = local.custom_domain ? null : true
    acm_certificate_arn            = local.custom_domain ? var.certificate_arn : null
    ssl_support_method             = local.custom_domain ? "sni-only" : null
    minimum_protocol_version       = local.custom_domain ? "TLSv1.2_2021" : null
  }
}

# The wildcards are the bucket's objects and a TLS-only Deny on s3:*.
#trivy:ignore:AWS-0057
data "aws_iam_policy_document" "bucket" {
  statement {
    sid       = "CloudFrontReadsSite"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.site.arn]
    }
  }
  statement {
    sid     = "TLSOnly"
    effect  = "Deny"
    actions = ["s3:*"]

    resources = [
      aws_s3_bucket.site.arn,
      "${aws_s3_bucket.site.arn}/*",
    ]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket     = aws_s3_bucket.site.id
  policy     = data.aws_iam_policy_document.bucket.json
  depends_on = [aws_s3_bucket_public_access_block.site]
}

output "url" {
  description = "Address of the company website."
  value       = "https://${local.custom_domain ? var.domain_names[0] : aws_cloudfront_distribution.site.domain_name}"
}
