import React, { useMemo, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { companyData } from '@/data/company';
import { SubmissionSuccessState } from '@/components/SubmissionSuccessState';
import { SubmissionErrorState } from '@/components/SubmissionErrorState';
import { ResponsivePicture } from '@/components/ResponsivePicture';
import mediaCoreManifest from '@/data/mediaCoreManifest.json';
import { registerMediaManifest } from '@/utils/media';
import { useRouteSeo } from '@/utils/seo';
import '@/styles/fonts-bricolage.css';

registerMediaManifest(mediaCoreManifest);

export const ContactPage: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    vehicle: '',
    service: 'Detailing & Paint Care',
    message: '',
    honeypot: '',
  });

  const faqs = [
    {
      id: "faq-location",
      q: "Where is TMR AI Car Care located in Tiruppur?",
      a: (
        <>
          Our studio is located at Arulpuram, Tiruppur, Karaiputhur, Tamil Nadu — 641605. You can view our live studio location or get directions via{' '}
          <a href="#studio-location" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            Google Maps on this page
          </a>.
        </>
      ),
      plainAnswer: "Our studio is located at Arulpuram, Tiruppur, Karaiputhur, Tamil Nadu — 641605.",
    },
    {
      id: "faq-services",
      q: "What car detailing services does TMR AI Car Care offer in Tiruppur?",
      a: (
        <>
          We specialize in comprehensive automotive care including{' '}
          <Link to="/services/detailing-paint-care" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            detailing &amp; paint care
          </Link>,{' '}
          <Link to="/services/ceramic-coating" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            ceramic coating
          </Link>,{' '}
          <Link to="/services/ppf-paint-protection" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            paint protection film (PPF)
          </Link>,{' '}
          <Link to="/services/car-wash-cleaning" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            car wash &amp; cleaning
          </Link>, sun-control films, and premium car accessories.
        </>
      ),
      plainAnswer: "We specialize in comprehensive automotive care including detailing & paint care, ceramic coating, paint protection film (PPF), car wash & cleaning, sun-control films, and premium car accessories.",
    },
    {
      id: "faq-paint-correction",
      q: "What does TMR AI Car Care's paint correction service include?",
      a: (
        <>
          Our paint correction process uses multi-stage machine polishing to eliminate swirl marks, light scratches, oxidation, and water spots, restoring deep clarity and reflection before applying protective ceramic or PPF coatings.{' '}
          <Link to="/services/detailing-paint-care" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            Learn more about detailing &amp; paint care →
          </Link>
        </>
      ),
      plainAnswer: "Our paint correction process uses multi-stage machine polishing to eliminate swirl marks, light scratches, oxidation, and water spots, restoring deep clarity and reflection before applying protective ceramic or PPF coatings.",
    },
    {
      id: "faq-ceramic-coating",
      q: "How does ceramic coating protect my vehicle's paint?",
      a: (
        <>
          Ceramic coating forms a durable hydrophobic nanostructure barrier over your car's clear coat. It shields against UV rays, chemical stains, bird droppings, and road grime while delivering intense depth and hydrophobic water beading.{' '}
          <Link to="/services/ceramic-coating" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            Explore ceramic coating →
          </Link>
        </>
      ),
      plainAnswer: "Ceramic coating forms a durable hydrophobic nanostructure barrier over your car's clear coat. It shields against UV rays, chemical stains, bird droppings, and road grime while delivering intense depth and hydrophobic water beading.",
    },
    {
      id: "faq-coating-vs-ppf",
      q: "What is the difference between ceramic coating and PPF?",
      a: (
        <>
          Ceramic coating is a liquid polymer surface guard that enhances gloss and chemical stain resistance. Paint Protection Film (PPF) is an ultra-durable clear TPU film designed to physically absorb heavy impacts from stone chips, gravel, and scratches.{' '}
          <Link to="/services/ppf-paint-protection" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            Compare PPF &amp; Ceramic Coating →
          </Link>
        </>
      ),
      plainAnswer: "Ceramic coating is a liquid polymer surface guard that enhances gloss and chemical stain resistance. Paint Protection Film (PPF) is an ultra-durable clear TPU film designed to physically absorb heavy impacts from stone chips, gravel, and scratches.",
    },
    {
      id: "faq-ppf",
      q: "Does TMR AI Car Care offer Paint Protection Film (PPF) installation?",
      a: (
        <>
          Yes, we provide computer-cut TPU Paint Protection Film (PPF) installation for full-body coverage or high-impact areas like bonnets, bumpers, side mirrors, and door edges at our Tiruppur studio.{' '}
          <Link to="/services/ppf-paint-protection" className="text-[#B83200] font-bold underline hover:text-[#0A0A0A] transition-colors">
            View PPF services →
          </Link>
        </>
      ),
      plainAnswer: "Yes, we provide computer-cut TPU Paint Protection Film (PPF) installation for full-body coverage or high-impact areas like bonnets, bumpers, side mirrors, and door edges at our Tiruppur studio.",
    },
    {
      id: "faq-appointment",
      q: "Do I need an appointment for car detailing in Tiruppur?",
      a: "Yes, detailing, ceramic coating, and PPF installations operate strictly by appointment to dedicate tailored studio time and bay space to every vehicle. Car wash services are available subject to daily bay capacity.",
      plainAnswer: "Yes, detailing, ceramic coating, and PPF installations operate strictly by appointment to dedicate tailored studio time and bay space to every vehicle. Car wash services are available subject to daily bay capacity.",
    },
    {
      id: "faq-inspection",
      q: "Can my vehicle be inspected before choosing a detailing service?",
      a: "Absolutely. We conduct pre-service paint inspections at our Arulpuram studio to measure paint depth, analyze surface defects, and recommend the exact service your vehicle requires.",
      plainAnswer: "Absolutely. We conduct pre-service paint inspections at our Arulpuram studio to measure paint depth, analyze surface defects, and recommend the exact service your vehicle requires.",
    },
    {
      id: "faq-hours",
      q: "What are TMR AI Car Care's studio working hours?",
      a: "Our Tiruppur studio is open Monday through Sunday from 9:30 AM to 7:00 PM.",
      plainAnswer: "Our Tiruppur studio is open Monday through Sunday from 9:30 AM to 7:00 PM.",
    },
    {
      id: "faq-contact",
      q: "How can I contact TMR AI Car Care for a detailing enquiry?",
      a: "You can reach our team via WhatsApp at +91 96556 26217, call our studio at +91 96556 26217, email 3m.chandramohankandhavelu@gmail.com, or submit the direct consultation form above.",
      plainAnswer: "You can reach our team via WhatsApp at +91 96556 26217, call our studio at +91 96556 26217, email 3m.chandramohankandhavelu@gmail.com, or submit the direct consultation form above.",
    },
  ];

  const extraSchemas = useMemo(
    () => [
      {
        '@type': 'FAQPage',
        mainEntity: faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.q,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.plainAnswer,
          },
        })),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useRouteSeo({ path: '/contact', extraSchemas });

  const [submitStatus, setSubmitStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [generatedWhatsappUrl, setGeneratedWhatsappUrl] = useState<string>('');
  const [formErrorMessage, setFormErrorMessage] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const isSubmittingRef = React.useRef<boolean>(false);
  const enquiryIdempotencyRef = React.useRef<{ signature: string; key: string }>({
    signature: '',
    key: '',
  });
  const [shouldLoadMap, setShouldLoadMap] = useState<boolean>(false);
  const mapStageRef = React.useRef<HTMLDivElement>(null);

  const generateEnquiryKey = (): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `tmr-enq-${crypto.randomUUID()}`;
    }
    return `tmr-enq-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  };

  useEffect(() => {
    if (shouldLoadMap) return;
    const el = mapStageRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldLoadMap(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldLoadMap(true);
          io.disconnect();
        }
      },
      { rootMargin: '100px 0px', threshold: 0.01 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shouldLoadMap]);

  const toggleFaq = (idx: number) => {
    setOpenFaq(openFaq === idx ? null : idx);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    if (!formData.name.trim() || !formData.phone.trim() || !formData.vehicle.trim()) {
      setFormErrorMessage('Please provide your name, phone number, and vehicle details before submitting.');
      setSubmitStatus('error');
      return;
    }

    const payloadSignature = JSON.stringify({
      name: formData.name.trim(),
      phone: formData.phone.trim(),
      vehicle: formData.vehicle.trim(),
      service: formData.service.trim(),
      message: formData.message.trim(),
    });
    if (enquiryIdempotencyRef.current.signature !== payloadSignature || !enquiryIdempotencyRef.current.key) {
      enquiryIdempotencyRef.current = {
        signature: payloadSignature,
        key: generateEnquiryKey(),
      };
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFormErrorMessage('');

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': enquiryIdempotencyRef.current.key,
        },
        body: JSON.stringify(formData),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 429) {
          const retryAfterRaw = res.headers?.get?.('retry-after');
          const waitSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : NaN;
          setFormErrorMessage(
            Number.isFinite(waitSeconds) && waitSeconds > 0
              ? `Too many enquiry attempts. Please wait ${waitSeconds} seconds and try again, or contact us directly on WhatsApp.`
              : data?.error || 'Too many requests right now. Please wait a moment and try again.'
          );
        } else {
          setFormErrorMessage(
            data?.error || "We couldn't send your enquiry right now. Please try again or contact us directly on WhatsApp."
          );
        }
        setSubmitStatus('error');
        return;
      }

      enquiryIdempotencyRef.current = { signature: '', key: '' };

      // WhatsApp URL with encoded message
      const whatsappText = `TMR AI Car Care — Website Enquiry\nName: ${formData.name.trim()}\nPhone: ${formData.phone.trim()}\nVehicle: ${formData.vehicle.trim()}\nService: ${formData.service.trim()}\nMessage: ${formData.message.trim() || 'None provided'}\nWebsite:\nhttps://tmraicarcare.com`;
      const url = `https://wa.me/919655626217?text=${encodeURIComponent(whatsappText)}`;

      setGeneratedWhatsappUrl(url);
      setSubmitStatus('success');
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      setFormErrorMessage("We couldn't send your enquiry right now. Please try again or contact us directly on WhatsApp.");
      setSubmitStatus('error');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full bg-[#F5F4EF] text-[#050505] font-manrope selection:bg-[#FF4B00] selection:text-white">
      
      {/* 01 / FULL-BLEED EDITORIAL CONTACT HERO — 100% UNTOUCHED */}
      <section data-navbar-theme="light" className="relative w-full h-screen min-h-[680px] border-b border-[#D8D8D5] overflow-hidden">
        <div className="w-full h-full grid grid-cols-1 lg:grid-cols-12">
          
          {/* LEFT EDITORIAL PANEL: Muted Soft Pastel Orange / Peach (#F4C1A5) */}
          <div className="lg:col-span-6 bg-[#F4C1A5] text-[#0A0A0A] p-8 sm:p-14 lg:p-20 lg:pl-[8vw] pt-28 sm:pt-36 flex flex-col justify-center h-full relative">
            
            {/* Headline — First Major Visual Element */}
            <div>
              <h1 className="font-['Instrument_Serif','Editorial_New',serif] font-normal text-3xl sm:text-6xl lg:text-[88px] text-[#0A0A0A] uppercase tracking-tight leading-[0.96] select-none">
                GET IN <br />
                TOUCH WITH <br />
                <span className="font-['Bricolage_Grotesque',serif] font-extrabold italic text-[#9A2800] lowercase pr-4 inline-block transform -rotate-1">
                  tmr.
                </span>
              </h1>
            </div>

            {/* Supporting Copy & CTA */}
            <div className="space-y-6 pt-6 sm:pt-12">
              <p className="font-manrope text-sm sm:text-base text-[#3A3837] leading-relaxed max-w-md font-normal border-l-2 border-[#9A2800] pl-4">
                Tell us what your vehicle needs and we'll help you find the right next step.
              </p>

              <div>
                <a
                  href="#contact-details"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById('contact-details')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-3 font-manrope font-extrabold text-xs uppercase tracking-widest text-[#0A0A0A] hover:text-[#9A2800] transition-colors group cursor-pointer py-2 min-h-[44px]"
                >
                  <span>CONTACT TMR</span>
                  <span className="text-base text-[#9A2800] group-hover:translate-x-1.5 transition-transform duration-300">→</span>
                </a>
              </div>
            </div>

          </div>

          {/* RIGHT PHOTOGRAPHIC PANEL: Dedicated Generated Automotive Detailing Photo */}
          <div className="lg:col-span-6 relative min-h-[360px] lg:h-full bg-[#0A0A0A] overflow-hidden">
            <ResponsivePicture
              src="/images/contact/contact-hero-generated.jpg"
              alt="Professional automotive detailing, vehicle paint care and surface refinement inside studio"
              sizes="(max-width: 1024px) 100vw, 50vw"
              fetchPriority="high"
              className="w-full h-full object-cover object-center"
            />
          </div>

        </div>
      </section>

      {/* 02 / COMBINED CONTACT + ENQUIRY SECTION (ONE PREMIUM EDITORIAL COMPOSITION) */}
      <section
        id="contact-details"
        className="relative w-full py-20 sm:py-32 border-b border-[#D8D8D5] scroll-mt-20 overflow-hidden bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-[#F9F7F2] via-[#F1EEE7] to-[#E5E0D5]"
      >
        {/* Subtle Atmospheric Vignette Layer */}
        <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,_transparent_45%,_rgba(0,0,0,0.05)_100%)]" />

        <div className="relative z-10 max-w-[1360px] mx-auto px-5 md:px-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
            
            {/* LEFT COLUMN (6 cols): Pure Editorial Contact Details & Channels */}
            <div className="lg:col-span-6 space-y-10">
              
              <div className="space-y-4">
                <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#B83200] block">
                  COMMUNICATION CHANNELS
                </span>
                <h2 className="font-['Instrument_Serif','Editorial_New',serif] font-normal text-3xl sm:text-5xl lg:text-7xl uppercase tracking-tight text-[#0A0A0A] leading-[0.96]">
                  TELL US WHAT <br />
                  YOUR CAR <span className="font-['Bricolage_Grotesque',serif] font-extrabold italic text-[#B83200] lowercase pr-2 inline-block transform -rotate-1">needs.</span>
                </h2>
                <p className="font-manrope text-base sm:text-lg text-[#54534F] leading-relaxed max-w-lg">
                  Tell us what you drive, what it needs, and we'll help you find the right next step.
                </p>
              </div>

              {/* Editorial Clickable Contact Rows */}
              <div className="border-t border-[#D8D8D5] divide-y divide-[#D8D8D5]">
                {/* WhatsApp Row */}
                <a
                  href={`https://wa.me/${companyData.contact.whatsapp}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 group hover:pl-3 transition-all duration-300 min-h-[44px]"
                >
                  <div>
                    <span className="font-mono text-[11px] font-bold text-[#B83200] uppercase tracking-widest block mb-1">
                      01 / WHATSAPP DIRECT
                    </span>
                    <span className="font-manrope font-extrabold text-xl sm:text-2xl text-[#0A0A0A] group-hover:text-[#B83200] transition-colors">
                      {companyData.contact.whatsappFormatted}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-2 font-mono text-xs font-bold text-[#B83200] uppercase tracking-widest pt-2 sm:pt-0">
                    <span>CHAT NOW</span>
                    <span className="text-base group-hover:translate-x-1.5 transition-transform duration-300">→</span>
                  </div>
                </a>

                {/* Call Row */}
                <a
                  href={`tel:${companyData.contact.phone}`}
                  className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 group hover:pl-3 transition-all duration-300 min-h-[44px]"
                >
                  <div>
                    <span className="font-mono text-[11px] font-bold text-[#B83200] uppercase tracking-widest block mb-1">
                      02 / CALL STUDIO
                    </span>
                    <span className="font-manrope font-extrabold text-xl sm:text-2xl text-[#0A0A0A] group-hover:text-[#B83200] transition-colors">
                      {companyData.contact.phoneFormatted}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-2 font-mono text-xs font-bold text-[#B83200] uppercase tracking-widest pt-2 sm:pt-0">
                    <span>CALL NOW</span>
                    <span className="text-base group-hover:translate-x-1.5 transition-transform duration-300">→</span>
                  </div>
                </a>

                {/* Email Row */}
                <a
                  href={`mailto:${companyData.contact.email}`}
                  className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 group hover:pl-3 transition-all duration-300 min-h-[44px]"
                >
                  <div>
                    <span className="font-mono text-[11px] font-bold text-[#B83200] uppercase tracking-widest block mb-1">
                      03 / EMAIL CONSULTATION
                    </span>
                    <span className="font-manrope font-extrabold text-sm sm:text-base md:text-lg lg:text-xl text-[#0A0A0A] group-hover:text-[#B83200] transition-colors break-all">
                      {companyData.contact.email}
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-2 font-mono text-xs font-bold text-[#B83200] uppercase tracking-widest pt-2 sm:pt-0">
                    <span>SEND MAIL</span>
                    <span className="text-base group-hover:translate-x-1.5 transition-transform duration-300">→</span>
                  </div>
                </a>
              </div>

              {/* Factual Information Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-4 border-t border-[#D8D8D5]">
                {/* Location Block */}
                <div id="tiruppur-workshop" className="space-y-2 scroll-mt-24">
                  <span className="font-mono text-[11px] font-bold text-[#B83200] uppercase tracking-widest block">
                    STUDIO
                  </span>
                  <p className="font-manrope font-bold text-sm text-[#0A0A0A] leading-relaxed">
                    {companyData.address.fullText}
                  </p>
                  <div className="pt-1">
                    <a
                      href={companyData.mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 font-mono font-bold text-xs uppercase tracking-widest text-[#B83200] hover:text-[#0A0A0A] transition-colors group"
                    >
                      <span>GET DIRECTIONS</span>
                      <span className="group-hover:translate-x-1 transition-transform">↗</span>
                    </a>
                  </div>
                </div>

                {/* Hours Block */}
                <div id="workshop-hours" className="space-y-2 scroll-mt-24">
                  <span className="font-mono text-[11px] font-bold text-[#B83200] uppercase tracking-widest block">
                    HOURS
                  </span>
                  <div>
                    <p className="font-manrope font-bold text-sm text-[#0A0A0A]">{companyData.hours.weekdays}</p>
                    <p className="font-manrope text-xs text-[#54534F] pt-1">{companyData.hours.sunday}</p>
                  </div>
                </div>
              </div>

            </div>

            {/* RIGHT COLUMN (6 cols): Integrated Charcoal Consultation Form Container */}
            <div className="lg:col-span-6">
              {submitStatus === 'success' ? (
                <SubmissionSuccessState
                  whatsappUrl={generatedWhatsappUrl}
                  onReset={() => {
                    enquiryIdempotencyRef.current = { signature: '', key: '' };
                    setFormData({
                      name: '',
                      phone: '',
                      vehicle: '',
                      service: 'Detailing & Paint Care',
                      message: '',
                      honeypot: '',
                    });
                    setSubmitStatus('idle');
                  }}
                />
              ) : submitStatus === 'error' ? (
                <SubmissionErrorState
                  errorMessage={formErrorMessage}
                  onRetry={() => setSubmitStatus('idle')}
                />
              ) : (
                <div className="bg-[#121212]/95 backdrop-blur-md p-8 sm:p-12 rounded-2xl border border-white/10 shadow-2xl text-white space-y-6">
                  <div>
                    <span className="font-mono text-[11px] font-bold text-[#FF4B00] uppercase tracking-widest block mb-1">
                      DIRECT CONSULTATION
                    </span>
                    <h3 className="font-manrope font-extrabold text-2xl sm:text-3xl uppercase tracking-tight text-white">
                      START YOUR ENQUIRY.
                    </h3>
                  </div>

                  <form onSubmit={handleFormSubmit} className="space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div>
                        <label htmlFor="contact-name" className="block text-[11px] font-mono font-bold uppercase tracking-wider text-[#FF4B00] mb-2">
                          YOUR NAME
                        </label>
                        <input
                          id="contact-name"
                          minLength={2}
                          maxLength={100}
                          pattern=".*\S.*\S.*"
                          title="Enter your name with at least two characters."
                          name="name"
                          type="text"
                          autoComplete="name"
                          required
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                          placeholder="e.g. Rahul Sharma"
                          className="w-full bg-white/[0.04] border border-white/15 rounded-lg p-3.5 text-sm text-white focus:border-[#FF4B00] focus:bg-white/[0.08] focus:outline-none transition-all duration-300 placeholder:text-white/60"
                        />
                      </div>

                      <div>
                        <label htmlFor="contact-phone" className="block text-[11px] font-mono font-bold uppercase tracking-wider text-[#FF4B00] mb-2">
                          PHONE / WHATSAPP NUMBER
                        </label>
                        <input
                          id="contact-phone"
                          maxLength={25}
                          pattern="(?:\D*\d){7,}\D*"
                          title="Include at least seven digits, with the country code if applicable."
                          name="phone"
                          type="tel"
                          autoComplete="tel"
                          required
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                          placeholder="+91 96556 26217"
                          className="w-full bg-white/[0.04] border border-white/15 rounded-lg p-3.5 text-sm text-white focus:border-[#FF4B00] focus:bg-white/[0.08] focus:outline-none transition-all duration-300 placeholder:text-white/60"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div>
                        <label htmlFor="contact-vehicle" className="block text-[11px] font-mono font-bold uppercase tracking-wider text-[#FF4B00] mb-2">
                          VEHICLE MAKE &amp; MODEL
                        </label>
                        <input
                          id="contact-vehicle"
                          minLength={2}
                          maxLength={100}
                          pattern=".*\S.*\S.*"
                          title="Enter a make and model with at least two characters."
                          name="vehicle"
                          type="text"
                          required
                          value={formData.vehicle}
                          onChange={(e) => setFormData({ ...formData, vehicle: e.target.value })}
                          placeholder="e.g. BMW M4 / Porsche 911"
                          className="w-full bg-white/[0.04] border border-white/15 rounded-lg p-3.5 text-sm text-white focus:border-[#FF4B00] focus:bg-white/[0.08] focus:outline-none transition-all duration-300 placeholder:text-white/60"
                        />
                      </div>

                      <div>
                        <label htmlFor="contact-service" className="block text-[11px] font-mono font-bold uppercase tracking-wider text-[#FF4B00] mb-2">
                          SERVICE INTEREST
                        </label>
                        <select
                          id="contact-service"
                          name="service"
                          value={formData.service}
                          onChange={(e) => setFormData({ ...formData, service: e.target.value })}
                          className="w-full bg-[#181818] border border-white/15 rounded-lg p-3.5 text-sm text-white focus:border-[#FF4B00] focus:outline-none transition-all duration-300 cursor-pointer"
                        >
                          <option value="Car Wash & Cleaning">Car Wash &amp; Cleaning</option>
                          <option value="Detailing & Paint Care">Detailing &amp; Paint Care</option>
                          <option value="Ceramic Coating">Ceramic Coating</option>
                          <option value="PPF & Paint Protection">PPF &amp; Paint Protection</option>
                          <option value="Sun-Control Films">Sun-Control Films</option>
                          <option value="Car Accessories">Car Accessories</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="contact-message" className="block text-[11px] font-mono font-bold uppercase tracking-wider text-[#FF4B00] mb-2">
                        MESSAGE / SPECIFIC REQUIREMENTS
                      </label>
                      <textarea
                        id="contact-message"
                        maxLength={2000}
                        name="message"
                        rows={3}
                        value={formData.message}
                        onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                        placeholder="Tell us about your vehicle's current condition or specific services needed..."
                        className="w-full bg-white/[0.04] border border-white/15 rounded-lg p-3.5 text-sm text-white focus:border-[#FF4B00] focus:bg-white/[0.08] focus:outline-none transition-all duration-300 placeholder:text-white/60"
                      />
                    </div>

                    {/* Invisible anti-spam honeypot */}
                    <div style={{ display: 'none' }} aria-hidden="true">
                      <label htmlFor="hp_contact_site">Leave empty</label>
                      <input
                        id="hp_contact_site"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={formData.honeypot}
                        onChange={(e) => setFormData({ ...formData, honeypot: e.target.value })}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-4 sm:py-5 bg-[#C43400] text-white font-manrope font-extrabold text-xs uppercase tracking-widest rounded-lg hover:bg-white hover:text-[#0A0A0A] transition-all duration-300 flex items-center justify-center gap-3 group shadow-xl disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <span>{isSubmitting ? 'PROCESSING ENQUIRY...' : 'SUBMIT ENQUIRY VIA WHATSAPP'}</span>
                      <span className="text-base group-hover:translate-x-1.5 transition-transform duration-300">→</span>
                    </button>
                  </form>
                </div>
              )}
            </div>

          </div>
        </div>
      </section>

      {/* 03 / DEDICATED STUDIO LOCATION SECTION (REAL GOOGLE MAPS EMBED) */}
      <section id="studio-location" className="relative w-full py-20 sm:py-28 bg-[#0A0A0A] text-white border-b border-[#222222] overflow-hidden">
        {/* Subtle Atmospheric Vignette Layer */}
        <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,_transparent_45%,_rgba(0,0,0,0.65)_100%)]" />

        <div className="relative z-10 max-w-[1360px] mx-auto px-6 md:px-16 space-y-10">
          
          {/* Header Row */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-2">
              <h2 className="font-manrope font-extrabold text-3xl sm:text-5xl uppercase tracking-tight text-white">
                VISIT THE STUDIO.
              </h2>
              <p className="font-manrope text-sm sm:text-base text-[#D8D8D5] max-w-xl">
                {companyData.address.fullText}
              </p>
            </div>

            <div>
              <a
                href={companyData.mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-[#C43400] text-white px-8 py-4 font-manrope font-extrabold text-xs uppercase tracking-widest hover:bg-white hover:text-[#0A0A0A] transition-colors shadow-lg inline-flex items-center gap-2"
              >
                <span>OPEN IN GOOGLE MAPS</span>
                <span>↗</span>
              </a>
            </div>
          </div>

          {/* Real Google Maps Embed Container (Intersection/Click Facade prevents eager 3rd-party cost on Slow-4G) */}
          <div
            ref={mapStageRef}
            className="w-full h-[400px] sm:h-[480px] rounded-2xl border border-white/15 overflow-hidden shadow-2xl relative bg-[#111111] flex items-center justify-center"
          >
            {shouldLoadMap ? (
              <iframe
                title="TMR AI Car Care Studio Location Map"
                src={`https://maps.google.com/maps?q=${encodeURIComponent(companyData.address.fullText)}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
                className="w-full h-full border-0 filter contrast-125 brightness-90 hover:filter-none transition-all duration-700"
                allowFullScreen
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            ) : (
              <div className="p-8 text-center space-y-4">
                <p className="font-mono text-xs uppercase tracking-widest text-white/60">
                  TMR AI CAR CARE — ARULPURAM, TIRUPPUR
                </p>
                <button
                  type="button"
                  onClick={() => setShouldLoadMap(true)}
                  className="bg-white/10 hover:bg-[#FF4B00] text-white px-6 py-3 rounded-lg font-manrope font-bold text-xs uppercase tracking-widest transition-colors"
                >
                  LOAD INTERACTIVE MAP
                </button>
              </div>
            )}
          </div>

        </div>
      </section>

      {/* 04 / FULL-WIDTH SEO-OPTIMIZED FAQ SECTION */}
      <section
        id="contact-faq"
        className="relative w-full min-h-[85vh] py-24 sm:py-36 border-b border-[#D8D8D5] overflow-hidden bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#FAF8F5] via-[#F1EEE7] to-[#E8E4DB]"
      >
        {/* Soft Radial Vignette Overlay */}
        <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,_transparent_50%,_rgba(0,0,0,0.05)_100%)]" />

        <div className="relative z-10 max-w-[1440px] mx-auto px-6 md:px-[6vw] lg:px-[8vw]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-20 items-start">
            
            {/* Left Column (5 cols): Editorial Headline & Intro */}
            <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-28">
              <h2 className="font-['Instrument_Serif','Editorial_New',serif] font-normal text-5xl sm:text-7xl uppercase tracking-tight text-[#0A0A0A] leading-[0.96]">
                FREQUENTLY <br />
                ASKED <br />
                <span className="font-['Bricolage_Grotesque',serif] font-extrabold italic text-[#B83200] lowercase pr-2 inline-block transform -rotate-1">
                  questions.
                </span>
              </h2>

              <p className="font-manrope text-base sm:text-lg text-[#54534F] leading-relaxed max-w-md">
                Find practical answers about TMR AI Car Care services, appointments, vehicle care, paint correction, ceramic coating, PPF, and visiting our Tiruppur studio.
              </p>

              <div className="pt-4">
                <a
                  href="#contact-details"
                  className="inline-flex items-center gap-2 font-mono text-xs font-bold text-[#B83200] uppercase tracking-widest hover:text-[#0A0A0A] transition-colors group"
                >
                  <span>HAVE A SPECIFIC QUESTION? CONTACT US</span>
                  <span className="group-hover:translate-x-1.5 transition-transform duration-300">→</span>
                </a>
              </div>
            </div>

            {/* Right Column (7 cols): Full-Width Expandable FAQ Accordion */}
            <div className="lg:col-span-7 border-t border-[#D8D8D5] divide-y divide-[#D8D8D5]">
              {faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={faq.id}
                    className={`transition-colors duration-300 ${
                      isOpen ? 'bg-white/40' : 'hover:bg-white/20'
                    }`}
                    onMouseEnter={() => {
                      if (window.innerWidth >= 1024) {
                        setOpenFaq(idx);
                      }
                    }}
                  >
                    <button
                      type="button"
                      id={`faq-btn-${idx}`}
                      aria-expanded={isOpen}
                      aria-controls={`faq-ans-${idx}`}
                      onClick={() => toggleFaq(idx)}
                      className="w-full py-7 px-2 flex items-center justify-between text-left group cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#B83200]/40"
                    >
                      <div className="flex items-baseline gap-4 pr-6">
                        <span className="font-mono text-xs font-bold text-[#B83200] shrink-0">
                          0{idx + 1}
                        </span>
                        <span className={`font-manrope font-extrabold text-lg sm:text-xl transition-colors duration-300 ${
                          isOpen ? 'text-[#B83200]' : 'text-[#0A0A0A] group-hover:text-[#B83200]'
                        }`}>
                          {faq.q}
                        </span>
                      </div>

                      <span className={`font-mono text-2xl text-[#B83200] transition-transform duration-300 shrink-0 ${
                        isOpen ? 'rotate-180' : 'group-hover:scale-110'
                      }`}>
                        {isOpen ? '−' : '+'}
                      </span>
                    </button>

                    {isOpen && (
                      <div
                        id={`faq-ans-${idx}`}
                        role="region"
                        aria-labelledby={`faq-btn-${idx}`}
                        className="pb-8 px-2 pl-10 animate-fade-in"
                      >
                        <p className="font-manrope text-base text-[#4A4846] leading-relaxed border-l-2 border-[#FF4B00] pl-5">
                          {faq.a}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

          </div>
        </div>
      </section>

    </div>
  );
};
