"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useRouter, useParams } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import PhotoUpload from "@/components/PhotoUpload";
import { SIMPLE_CATEGORIES, normalizeCategory } from "@/lib/categories";

export default function EditJobPage() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useParams();
  const jobId = params.id as string;

  const [formData, setFormData] = useState({
    title: "",
    description: "",
    category: "",
    budget: "",
    city: "",
    province: "ON",
    zipCode: ""
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [initialPhotos, setInitialPhotos] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  const photoOnly = status === 'assigned' || status === 'in_progress';

  // Load job data
  useEffect(() => {
    if (user && jobId) {
      fetchJob();
    }
  }, [user, jobId]);

  const fetchJob = async () => {
    try {
      const response = await fetch(`/api/homeowner/jobs/${jobId}`);
      if (response.ok) {
        const job = await response.json();
        setFormData({
          title: job.title,
          description: job.description,
          // Normalize so a job saved under a legacy/detailed category value (or
          // one created before this fix) still shows as correctly selected —
          // same canonical set used by contractor subscriptions/matching.
          category: normalizeCategory(job.category),
          budget: job.budget ? job.budget.toString() : "",
          city: job.city || "",
          province: job.province || "ON",
          zipCode: job.zipCode || ""
        });
        setPhotos(job.photos || []);
        setInitialPhotos(job.photos || []);
        setStatus(job.status || "");
        setReadOnly(Boolean(job.readOnly));
      } else {
        setError("Failed to load job");
      }
    } catch (error) {
      console.error('Error fetching job:', error);
      setError("Failed to load job");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!user) {
      setError("You must be signed in to edit a job");
      return;
    }

    // Validate required fields
    if (readOnly) {
      setError("This job is read only.");
      return;
    }

    if (!photoOnly && (!formData.title || !formData.category || !formData.description || !formData.city || !formData.province)) {
      setError("Please fill in all required fields: Title, Category, Description, City, and Province.");
      return;
    }
    if (photoOnly && !window.confirm("Photos saved to this posted job may be visible to contractors with access. Continue?")) return;

    setIsSubmitting(true);
    setError("");

    try {
      const response = await fetch(`/api/homeowner/jobs/${jobId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(photoOnly ? { photos, expectedPhotos: initialPhotos, confirmPhotoSharing: true } : {
          title: formData.title,
          description: formData.description,
          category: formData.category,
          budget: formData.budget,
          city: formData.city,
          province: formData.province,
          zipCode: formData.zipCode,
          photos: photos
        }),
      });

      if (response.ok) {
        router.refresh();
        router.push(`/homeowner/jobs/${jobId}`);
      } else {
        const data = await response.json();
        setError(data.error || "Failed to update job");
      }
    } catch (error) {
      console.error("Error updating job:", error);
      setError(`An unexpected error occurred: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-rose-600 mx-auto mb-4"></div>
          <p>Loading job...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto mt-8 p-6 bg-yellow-50 border border-yellow-200 rounded-lg">
        <h2 className="text-xl font-semibold text-yellow-800 mb-2">Sign In Required</h2>
        <p className="text-yellow-700">Please sign in to edit your job.</p>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <Card className="max-w-3xl mx-auto">
        <CardHeader>
          <h1 className="text-3xl font-bold">Edit Job</h1>
          <p className="text-gray-600">Update your job details</p>
        </CardHeader>
        <CardContent>
          {photoOnly && (
            <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-lg text-amber-800">
              A contractor has been selected for this job. To protect the agreement, only photos can be updated.
            </div>
          )}
          {error && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Title */}
            <div>
              <label htmlFor="title" className="block text-sm font-medium text-gray-700 mb-2">
                Job Title *
              </label>
              <input
                type="text"
                id="title"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="e.g., Kitchen Renovation"
                disabled={readOnly || photoOnly}
                required
              />
            </div>

            {/* Category */}
            <div>
              <label htmlFor="category" className="block text-sm font-medium text-gray-700 mb-2">
                Category *
              </label>
              <select
                id="category"
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                disabled={readOnly || photoOnly}
                required
              >
                <option value="">Select a category</option>
                {SIMPLE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Description */}
            <div>
              <label htmlFor="description" className="block text-sm font-medium text-gray-700 mb-2">
                Description *
              </label>
              <textarea
                id="description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows={6}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="Describe your project in detail..."
                disabled={readOnly || photoOnly}
                required
              />
            </div>

            {/* Budget */}
            <div>
              <label htmlFor="budget" className="block text-sm font-medium text-gray-700 mb-2">
                Budget
              </label>
              <input
                type="text"
                id="budget"
                value={formData.budget}
                onChange={(e) => setFormData({ ...formData, budget: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="e.g., $5,000 - $10,000"
                disabled={readOnly || photoOnly}
              />
            </div>

            {/* City */}
            <div>
              <label htmlFor="city" className="block text-sm font-medium text-gray-700 mb-2">
                City / Location *
              </label>
              <input
                type="text"
                id="city"
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="e.g., Toronto"
                disabled={readOnly || photoOnly}
                required
              />
            </div>

            {/* Province */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="province" className="block text-sm font-medium text-gray-700 mb-2">
                  Province *
                </label>
                <select
                  id="province"
                  value={formData.province}
                  onChange={(e) => setFormData({ ...formData, province: e.target.value })}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  disabled={readOnly || photoOnly}
                  required
                >
                  <option value="ON">Ontario</option>
                  <option value="QC">Quebec</option>
                  <option value="BC">British Columbia</option>
                  <option value="AB">Alberta</option>
                  <option value="MB">Manitoba</option>
                  <option value="SK">Saskatchewan</option>
                  <option value="NS">Nova Scotia</option>
                  <option value="NB">New Brunswick</option>
                  <option value="NL">Newfoundland and Labrador</option>
                  <option value="PE">Prince Edward Island</option>
                  <option value="NT">Northwest Territories</option>
                  <option value="YT">Yukon</option>
                  <option value="NU">Nunavut</option>
                </select>
              </div>
            </div>

            {/* Postal Code */}
            <div>
              <label htmlFor="zipCode" className="block text-sm font-medium text-gray-700 mb-2">
                Postal Code (Optional)
              </label>
              <input
                type="text"
                id="zipCode"
                value={formData.zipCode}
                onChange={(e) => setFormData({ ...formData, zipCode: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="e.g., M5H 2N2"
                disabled={readOnly || photoOnly}
              />
            </div>

            {/* Photos */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Photos
              </label>
              <PhotoUpload
                photos={photos}
                onPhotosChange={setPhotos}
                maxPhotos={5}
                disabled={readOnly}
                deleteOnRemove={false}
              />
            </div>

            {/* Submit Buttons */}
            <div className="flex gap-4">
              <Button
                type="submit"
                disabled={isSubmitting || readOnly}
                className="flex-1"
              >
                {isSubmitting ? 'Saving...' : 'Save Changes'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => router.push('/homeowner/jobs')}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
